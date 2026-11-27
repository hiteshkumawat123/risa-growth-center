import { NextResponse } from "next/server";
import { generateText, isStepCount, type ModelMessage } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { rpc } from "@/lib/db";
import { buildTools, type ProposalCard, type TraceItem } from "@/lib/copilot/tools";
import { systemPrompt } from "@/lib/copilot/prompt";

export const maxDuration = 300;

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

  const history: ModelMessage[] = (body.history ?? []).slice(-16).map((h) =>
    h.role === "assistant"
      ? { role: "assistant", content: h.toolContext ? `${h.content}\n\n<tool_context>\n${h.toolContext}\n</tool_context>` : h.content }
      : { role: "user", content: h.content });

  const google = createGoogleGenerativeAI({ apiKey });
  // Fallback chain: a busy or retired model should not take the copilot down.
  const models = (process.env.GEMINI_MODELS || `${process.env.GEMINI_MODEL || "gemini-3.8-flash"},gemini-3.7-flash,gemini-3.5-flash,gemini-3.5-flash-lite`)
    .split(",").map((m) => m.trim()).filter((m, i, a) => m && a.indexOf(m) === i);
  let trace: TraceItem[] = [];
  let cards: ProposalCard[] = [];
  let text = "";
  let modelId = models[0];
  let lastErr = "";
  const t0 = Date.now();
  for (const m of models) {
    modelId = m;
    trace = [];
    cards = [];
    try {
      const result = await generateText({
        model: google(m),
        system: systemPrompt({ asOf, page: body.page, filters: body.filters }),
        messages: [...history, { role: "user", content: message }],
        tools: buildTools({ asOf, threadId, trace, cards }),
        stopWhen: isStepCount(10),
        temperature: 0,
        maxRetries: 1,
        // Low thinking keeps multi-step tool use fast; each model gets a hard 80 s budget before we fall back.
        providerOptions: { google: { thinkingConfig: { thinkingLevel: "low" } } },
        abortSignal: AbortSignal.timeout(80_000),
        onStepFinish: (s) => console.log(`[copilot] ${m} step tools=${s.toolCalls.map((c) => c.toolName).join(",") || "-"} t=${Date.now() - t0}ms`),
      });
      console.log(`[copilot] ${m} done in ${Date.now() - t0}ms, ${trace.length} tool calls`);
      text = result.text?.trim() || "I ran the tools but did not produce a final answer. Please rephrase or ask a narrower question.";
      lastErr = "";
      break;
    } catch (e) {
      lastErr = (e as Error).message || "Model error";
      console.log(`[copilot] ${m} failed after ${Date.now() - t0}ms: ${lastErr.slice(0, 200)}`);
      if (Date.now() - t0 > 200_000) break;
      if (/timeout|aborted/i.test(lastErr)) continue;
      if (!/high demand|overloaded|unavailable|no longer available|not found|503|429|quota|exhausted|rate/i.test(lastErr)) break;
    }
  }
  if (lastErr) {
    text = /quota|rate|429|exhausted|high demand|overloaded|503/i.test(lastErr)
      ? "The AI provider is busy or rate-limited right now (free tier). Wait ~30 seconds and ask again. All dashboard numbers remain live."
      : `The copilot hit an error: ${lastErr.slice(0, 300)}`;
  }

  const ctx = toolContext(trace);
  await rpc("gc_chat_save", {
    p_thread: threadId, p_title: message.slice(0, 80),
    p_messages: [{ role: "user", content: { text: message, page: body.page } }, { role: "assistant", content: { text, cards, toolContext: ctx } }],
    p_tool_calls: trace.map((t) => ({ tool: t.tool, args: t.args, result: JSON.parse(JSON.stringify(t.result ?? null).slice(0, 200000) || "null"), ms: t.ms })),
  }).catch(() => null);

  return NextResponse.json({ threadId, text, trace, cards, toolContext: ctx, model: modelId });
}
