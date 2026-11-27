"use client";
import { useRef, useState } from "react";
import { CASES, type EvalCase } from "@/lib/eval-cases";
import { Button, Card, PageHeader, Table } from "@/components/ui";

type Result = { i: number; cat: string; q: string; pass: boolean | null; checks: { ok: boolean; why: string }[]; tools: string[]; answer: string; ms: number; model?: string };
const AS_OF = "2025-04-20T23:59:59+05:30";

async function post(path: string, body: unknown) {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j: Record<string, unknown>;
  try { j = JSON.parse(t); } catch { throw new Error(`${path} ${r.status}: ${t.slice(0, 120)}`); }
  if (!r.ok) throw new Error(`${path} ${r.status}: ${String(j.error ?? "")}`);
  return j;
}
const auditCount = async () => ((await post("/api/q", { metrics: ["audit_log"], asOf: AS_OF })) as { audit_log: { rows: unknown[] } }).audit_log.rows.length;
type ChatResp = { text: string; threadId: string; toolContext: string; trace?: { tool: string }[]; cards?: unknown[]; model?: string };
const ask = (message: string, threadId: string | null, history: unknown[]) => post("/api/chat", { message, threadId, history, asOf: AS_OF, page: "/eval", actor: "eval" }) as Promise<ChatResp>;

/** Runs the 32 auto-scored copilot cases against this deployment. Run "Reset to original dataset" first for the expected numbers. */
export default function Eval() {
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);
  const [cats, setCats] = useState<string>("");
  const stop = useRef(false);

  async function runCase(c: EvalCase, i: number): Promise<Result> {
    const t0 = Date.now();
    const checks: { ok: boolean; why: string }[] = [];
    let res: ChatResp | null = null;
    try {
      if (c.setup) await post("/api/mutate", { ...c.setup, actor: "eval-setup" });
      const history: unknown[] = []; let threadId: string | null = null;
      for (const f of c.follow ?? []) {
        const r = await ask(f, threadId, history);
        threadId = r.threadId;
        history.push({ role: "user", content: f }, { role: "assistant", content: r.text, toolContext: r.toolContext });
      }
      const before = c.card || c.noWrites ? await auditCount() : null;
      res = await ask(c.q, threadId, history);
      const text = res.text || "";
      const used = (res.trace ?? []).map((t) => t.tool);
      if (/busy or rate-limited|copilot hit an error/i.test(text)) checks.push({ ok: false, why: `model error: ${text.slice(0, 100)}` });
      if (c.tools) checks.push({ ok: c.tools.some((t) => used.includes(t)), why: `uses one of ${c.tools.join("/")} (used: ${used.join(",") || "none"})` });
      else if (c.cat !== "cannot" && c.cat !== "inject") checks.push({ ok: used.length > 0, why: `grounded in a tool call (used: ${used.join(",") || "none"})` });
      for (const re of c.must ?? []) checks.push({ ok: re.test(text), why: `answer matches ${re}` });
      for (const re of c.mustNot ?? []) checks.push({ ok: !re.test(text), why: `answer does not match ${re}` });
      if (c.card === true) checks.push({ ok: (res.cards ?? []).length > 0, why: "returns a confirmation card" });
      if (c.card === false) checks.push({ ok: (res.cards ?? []).length === 0, why: "no action proposed" });
      if (before != null) { const after = await auditCount(); checks.push({ ok: after === before, why: `no write before approval (audit ${before}→${after})` }); }
    } catch (e) { checks.push({ ok: false, why: `error: ${(e as Error).message}` }); }
    return { i, cat: c.cat, q: c.q, pass: checks.length > 0 && checks.every((x) => x.ok), checks, tools: (res?.trace ?? []).map((t) => t.tool), answer: res?.text ?? "", ms: Date.now() - t0, model: res?.model };
  }

  async function run() {
    setRunning(true); stop.current = false; setResults([]);
    const only = cats.split(",").map((s) => s.trim()).filter(Boolean);
    const list = CASES.map((c, i) => ({ c, i })).filter(({ c }) => !only.length || only.includes(c.cat));
    const out: Result[] = [];
    for (const { c, i } of list) {
      if (stop.current) break;
      setResults([...out, { i, cat: c.cat, q: c.q, pass: null, checks: [], tools: [], answer: "running…", ms: 0 }]);
      out.push(await runCase(c, i));
      setResults([...out]);
      (window as unknown as { __eval: Result[] }).__eval = out;
      await new Promise((r) => setTimeout(r, 4000)); // free-tier pacing
    }
    setRunning(false);
  }

  const done = results.filter((r) => r.pass !== null);
  const byCat: Record<string, { pass: number; total: number }> = {};
  for (const r of done) { byCat[r.cat] ??= { pass: 0, total: 0 }; byCat[r.cat].total++; if (r.pass) byCat[r.cat].pass++; }
  const passN = done.filter((r) => r.pass).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Chatbot eval" sub={`${CASES.length} auto-scored questions: 10 metric lookups, 6 calculations, 5 follow-ups, 5 cannot-answer, 4 actions (must return a card and write nothing), 2 prompt injections planted in data. Reset to the original dataset first (Data page); the injection cases add a brand and a task.`}>
        <div className="flex gap-2">
          <input className="rounded border border-line px-2 py-1 text-[13px]" placeholder="categories e.g. metric,calc" value={cats} onChange={(e) => setCats(e.target.value)} aria-label="Category filter" />
          {running ? <Button variant="danger" onClick={() => { stop.current = true; }}>Stop</Button> : <Button onClick={run}>Run eval</Button>}
        </div>
      </PageHeader>
      <Card title={done.length ? `Pass rate ${passN}/${done.length} = ${Math.round((passN / done.length) * 100)}%` : "Not run yet"}
        takeaway={Object.entries(byCat).map(([k, v]) => `${k} ${v.pass}/${v.total}`).join(" · ")}>
        <Table rows={results as unknown as Record<string, unknown>[]} dense rowKey={(r) => String(r.i)} cols={[
          { key: "pass", label: "", render: (r) => r.pass === null ? "…" : r.pass ? <b className="text-scale">PASS</b> : <b className="text-stop">FAIL</b> },
          { key: "cat", label: "Cat" },
          { key: "q", label: "Question", className: "max-w-[340px]" },
          { key: "tools", label: "Tools", render: (r) => <span className="text-[11px]">{(r.tools as string[]).join(", ")}</span> },
          { key: "checks", label: "Failed checks", className: "max-w-[300px]", render: (r) => <span className="text-[11px] text-stop">{(r.checks as Result["checks"]).filter((c) => !c.ok).map((c) => c.why).join(" · ")}</span> },
          { key: "ms", label: "s", align: "right", render: (r) => (Number(r.ms) / 1000).toFixed(0) },
        ]} />
      </Card>
    </div>
  );
}
