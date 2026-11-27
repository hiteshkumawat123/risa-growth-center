"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { asOfToTs, useApp } from "./app-state";

type Trace = { tool: string; args: unknown; result: unknown; ms: number };
type CardT = { action_id: string; kind: string; title: string; items: Record<string, unknown>[]; status?: "pending" | "approved" | "rejected" | "error" | "expired"; note?: string };
type Msg = { role: "user" | "assistant"; content: string; trace?: Trace[]; cards?: CardT[]; toolContext?: string; error?: boolean };

const SUGGESTIONS = [
  "Why are we behind the revised confirmed-deals target?",
  "Which of those deals are stuck and who owns them?",
  "What should we do?",
  "Create the tasks.",
  "How many cold deals are still open?",
  "How much sponsorship cash was in our bank before the 2025 fest?",
  "What is our win rate excluding in-kind deals?",
  "What happens to pre-fest cash if Track A pays only 30% before the fest?",
];

export function Copilot() {
  const { asOf, actor, bump, toast, setCopilotOpen, pendingQuestion, clearPending } = useApp();
  const path = usePathname();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let id: string | null = null;
    try { id = localStorage.getItem("gc.thread"); } catch { /* ignore */ }
    if (!id) return;
    setThreadId(id);
    fetch("/api/chat/threads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId: id }) })
      .then((r) => r.json())
      .then((j) => {
        const loaded: Msg[] = (j.messages ?? []).map((m: { role: "user" | "assistant"; content: { text: string; cards?: CardT[]; toolContext?: string } }) => ({
          role: m.role, content: m.content?.text ?? "", cards: m.content?.cards?.map((c) => ({ ...c, status: c.status ?? "pending" })), toolContext: m.content?.toolContext,
        }));
        setMsgs(loaded);
      }).catch(() => null);
  }, []);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content, toolContext: m.toolContext }));
    setMsgs((m) => [...m, { role: "user", content: q }]);
    setBusy(true);
    try {
      const r = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ threadId, message: q, history, page: path, asOf: asOfToTs(asOf), actor }),
      });
      const raw = await r.text();
      let j: { error?: string; threadId?: string; text: string; trace?: Trace[]; cards?: CardT[]; toolContext?: string };
      try { j = JSON.parse(raw); } catch { throw new Error(r.status === 504 || /timed out|error occurred/i.test(raw) ? "The analysis took too long (AI provider is slow right now). Please ask again or narrow the question." : raw.slice(0, 200)); }
      if (!r.ok) throw new Error(j.error || r.statusText);
      if (j.threadId && j.threadId !== threadId) { setThreadId(j.threadId); try { localStorage.setItem("gc.thread", j.threadId); } catch { /* ignore */ } }
      setMsgs((m) => [...m, { role: "assistant", content: j.text, trace: j.trace, cards: (j.cards ?? []).map((c: CardT) => ({ ...c, status: "pending" })), toolContext: j.toolContext }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: `⚠ ${(e as Error).message}`, error: true }]);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (pendingQuestion) { const q = pendingQuestion; clearPending(); void send(q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  async function decide(mi: number, ci: number, approve: boolean) {
    const card = msgs[mi].cards![ci];
    const r = await fetch("/api/actions/decide", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actionId: card.action_id, approve, actor }) });
    const j = await r.json();
    setMsgs((m) => m.map((x, i) => i !== mi ? x : { ...x, cards: x.cards!.map((c, k) => k !== ci ? c : { ...c, status: j.ok ? (approve ? "approved" : "rejected") : "error", note: j.ok ? (approve ? `Applied ${j.applied} change(s) as ${actor}` : "Rejected") : j.error }) }));
    if (j.ok && approve) { toast(`Approved: ${card.title}`); bump(); }
    if (!j.ok) toast(`Could not apply: ${j.error}`, "err");
  }

  function newThread() { setThreadId(null); setMsgs([]); try { localStorage.removeItem("gc.thread"); } catch { /* ignore */ } }

  return (
    <aside className="sticky top-[49px] flex h-[calc(100vh-49px)] w-[400px] shrink-0 flex-col border-l border-line bg-white" aria-label="AI Growth Analyst">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <div>
          <div className="text-[14px] font-semibold">✦ Growth Analyst & Copilot</div>
          <div className="text-[11px] text-stone-500">Answers from live data via tools · as of {asOf} · page {path}</div>
        </div>
        <div className="flex gap-1">
          <button onClick={newThread} className="rounded px-2 py-1 text-[12px] hover:bg-stone-100">New</button>
          <button onClick={() => setCopilotOpen(false)} className="rounded px-2 py-1 text-[12px] hover:bg-stone-100" aria-label="Close copilot">✕</button>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {!msgs.length && (
          <div className="space-y-2">
            <p className="text-[12.5px] text-stone-600">Ask about performance, bottlenecks, what to scale or stop. Every number comes from a tool call over the current data; actions need your approval.</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)} className="block w-full rounded-md border border-line px-2 py-1.5 text-left text-[12.5px] hover:border-sun hover:bg-sun-soft">{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-8 rounded-lg bg-ink px-3 py-2 text-[13px] text-white" : "text-[13px]"}>
            {m.role === "user" ? m.content : (
              <div className={`md ${m.error ? "text-stop" : ""}`}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                {m.cards?.map((c, ci) => (
                  <div key={c.action_id} className="mt-2 rounded-lg border-2 border-sun bg-sun-soft p-2">
                    <div className="text-[12.5px] font-semibold">Confirm: {c.title}</div>
                    <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto">
                      {c.items.map((it, k) => (
                        <li key={k} className="rounded bg-white px-2 py-1 text-[12px]">
                          {String(it.title ?? `${it.opportunity_id ?? it.campaign_id} → ${it.stage ?? it.status ?? ""}${it.budget_inr != null ? ` budget ₹${Number(it.budget_inr).toLocaleString("en-IN")}` : ""}`)}
                          {it.owner_id ? <span className="text-stone-500"> · {String(it.owner_id)}</span> : null}
                          {it.due_date ? <span className="text-stone-500"> · due {String(it.due_date)}</span> : null}
                        </li>
                      ))}
                    </ul>
                    {c.status === "pending" ? (
                      <div className="mt-2 flex gap-2">
                        <button onClick={() => decide(i, ci, true)} className="rounded bg-ink px-3 py-1 text-[12px] font-semibold text-white">Approve</button>
                        <button onClick={() => decide(i, ci, false)} className="rounded border border-line bg-white px-3 py-1 text-[12px]">Reject</button>
                      </div>
                    ) : <div className="mt-1 text-[12px] font-medium">{c.status === "approved" ? "✓ " : c.status === "rejected" ? "✕ " : "⚠ "}{c.note ?? c.status}</div>}
                  </div>
                ))}
                {!!m.trace?.length && (
                  <details className="mt-1 rounded border border-line bg-stone-50 px-2 py-1">
                    <summary className="cursor-pointer text-[11.5px] text-stone-500">How computed · {m.trace.length} tool call{m.trace.length > 1 ? "s" : ""}</summary>
                    <div className="mt-1 space-y-1">
                      {m.trace.map((t, k) => (
                        <div key={k} className="text-[11px]">
                          <div className="font-mono font-semibold">{t.tool} <span className="font-normal text-stone-500">({t.ms} ms)</span></div>
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-white p-1 text-[10.5px]">{JSON.stringify(t.args)}{"\n→ "}{JSON.stringify(t.result, null, 0).slice(0, 1500)}</pre>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="text-[12.5px] text-stone-500">Querying live data…</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="border-t border-line p-2">
        <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder="Ask a question, a follow-up, or for an action…"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
          className="w-full resize-none rounded-md border border-line px-2 py-1.5 text-[13px]" aria-label="Message the copilot" />
        <div className="mt-1 flex justify-between text-[11px] text-stone-500">
          <span>Enter to send · Shift+Enter new line</span>
          <button type="submit" disabled={busy || !input.trim()} className="rounded bg-ink px-3 py-1 text-[12px] font-semibold text-white disabled:opacity-40">Send</button>
        </div>
      </form>
    </aside>
  );
}
