import { NextResponse } from "next/server";
import { generateText, isStepCount, type ModelMessage } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { rpc } from "@/lib/db";
import { buildTools, type ProposalCard, type TraceItem } from "@/lib/copilot/tools";
import { systemPrompt } from "@/lib/copilot/prompt";

export const maxDuration = 60;

type Hist = { role: "user" | "assistant"; content: string; toolContext?: string };

/** Compact, size-capped record of tool results, replayed to the model on follow-ups ("those deals"). */
function toolContext(trace: TraceItem[]): string {
  const parts = trace.map((t) => {
    const r = t.result as Record<string, unknown> | null;
    const body = JSON.stringify(r && typeof r === "object" && "rows" in r ? { ...r, rows: (r.rows as unknown[]).slice(0, 30), sql: undefined } : r);
    return `${t.tool}(${JSON.stringify(t.args).slice(0, 300)}) -> ${body.slice(0, 2500)}`;
  });
  return parts.join("\n").slice(0, 9000);
}

export async function POST(req: Request) {
  const body = (await req.json()) as { threadId?: string | null; message: string; history?: Hist[]; page?: string; filters?: string; asOf?: string; actor?: string };
  const message = String(body.message ?? "").slice(0, 4000);
  if (!message.trim()) return NextResponse.json({ error: "Empty message" }, { status: 400 });
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "The copilot is not configured: set GEMINI_API_KEY in the deployment environment." }, { status: 503 });

  const asOf = body.asOf || "2025-04-20T23:59:59+05:30";
  let threadId = body.threadId ?? null;
  if (!threadId) threadId = await rpc<string>("gc_chat_save", { p_thread: null, p_title: message.slice(0, 80), p_messages: [], p_tool_calls: [] });

  const trace: TraceItem[] = [];
  const cards: ProposalCard[] = [];
  const tools = buildTools({ asOf, threadId, trace, cards });
  const history: ModelMessage[] = (body.history ?? []).slice(-16).map((h) =>
    h.role === "assistant"
      ? { role: "assistant", content: h.toolContext ? `${h.content}\n\n<tool_context>\n${h.toolContext}\n</tool_context>` : h.content }
      : { role: "user", content: h.content });

  const google = createGoogleGenerativeAI({ apiKey });
  const modelId = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  let text = "";
  try {
    const result = await generateText({
      model: google(modelId),
      system: systemPrompt({ asOf, page: body.page, filters: body.filters }),
      messages: [...history, { role: "user", content: message }],
      tools,
      stopWhen: isStepCount(12),
      temperature: 0,
    });
    text = result.text?.trim() || "";
    if (!text) text = "I ran the tools but did not produce a final answer. Please rephrase or ask a narrower question.";
  } catch (e) {
    const msg = (e as Error).message || "Model error";
    text = /quota|rate|429|exhausted/i.test(msg)
      ? "The AI provider's free-tier rate limit was hit. Wait ~30 seconds and ask again. (All dashboard numbers remain live.)"
      : `The copilot hit an error: ${msg.slice(0, 300)}`;
  }

  const ctx = toolContext(trace);
  await rpc("gc_chat_save", {
    p_thread: threadId, p_title: message.slice(0, 80),
    p_messages: [{ role: "user", content: { text: message, page: body.page } }, { role: "assistant", content: { text, cards, toolContext: ctx } }],
    p_tool_calls: trace.map((t) => ({ tool: t.tool, args: t.args, result: JSON.parse(JSON.stringify(t.result ?? null).slice(0, 200000) || "null"), ms: t.ms })),
  }).catch(() => null);

  return NextResponse.json({ threadId, text, trace, cards, toolContext: ctx, model: modelId });
}
