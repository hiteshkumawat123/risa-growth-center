"use client";
import { useState } from "react";
import type { MetricResult } from "./app-state";

const ORIGIN_STYLE: Record<string, string> = {
  sourced: "bg-emerald-50 text-emerald-800 border-emerald-200",
  simulated: "bg-violet-50 text-violet-800 border-violet-200",
  assumption: "bg-amber-50 text-amber-800 border-amber-200",
  user_entered: "bg-sky-50 text-sky-800 border-sky-200",
  mixed: "bg-stone-100 text-stone-700 border-stone-300",
  judgement: "bg-orange-50 text-orange-800 border-orange-200",
};
const ORIGIN_LABEL: Record<string, string> = {
  sourced: "Sourced", simulated: "Simulated", assumption: "Assumption", user_entered: "User-entered", mixed: "Mixed", judgement: "Judgement",
};

export function Badge({ origin, title }: { origin: string; title?: string }) {
  const o = origin || "mixed";
  return (
    <span title={title ?? `Data origin: ${ORIGIN_LABEL[o] ?? o}`}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-none ${ORIGIN_STYLE[o] ?? ORIGIN_STYLE.mixed}`}>
      {ORIGIN_LABEL[o] ?? o}
    </span>
  );
}

const VERDICT_STYLE: Record<string, string> = {
  SCALE: "bg-scale text-white", HOLD: "bg-hold text-white", CHANGE: "bg-change text-white", STOP: "bg-stop text-white",
  INSUFFICIENT: "bg-stone-200 text-stone-700", "NO DATA": "bg-stone-100 text-stone-600 border border-stone-300",
};
export function Verdict({ v }: { v: string }) {
  return <span className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold tracking-wide ${VERDICT_STYLE[v] ?? VERDICT_STYLE.HOLD}`}>{v}</span>;
}

export function SqlDrawer({ sql, extra }: { sql?: string | string[]; extra?: string }) {
  const [open, setOpen] = useState(false);
  if (!sql) return null;
  const list = Array.isArray(sql) ? sql : [sql];
  return (
    <div className="mt-2">
      <button onClick={() => setOpen(!open)} className="text-[12px] text-stone-500 underline-offset-2 hover:underline" aria-expanded={open}>
        {open ? "Hide SQL" : "View SQL"}
      </button>
      {open && (
        <div className="mt-1 space-y-2">
          {list.map((s, i) => (
            <pre key={i} className="max-h-64 overflow-auto rounded-md bg-ink p-3 text-[11.5px] leading-relaxed text-stone-100 whitespace-pre-wrap">{s}</pre>
          ))}
          {extra && <p className="text-[12px] text-stone-500">{extra}</p>}
        </div>
      )}
    </div>
  );
}

export function Card({ title, takeaway, origin, sql, children, actions, className = "", sqlNote }: {
  title: string; takeaway?: React.ReactNode; origin?: string; sql?: string | string[]; children: React.ReactNode;
  actions?: React.ReactNode; className?: string; sqlNote?: string;
}) {
  return (
    <section className={`rounded-xl border border-line bg-white p-4 shadow-[0_1px_0_rgba(0,0,0,0.03)] ${className}`}>
      <header className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight">{title}</h2>
          {takeaway && <p className="mt-1 text-[13px] text-stone-600">{takeaway}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}{origin && <Badge origin={origin} />}</div>
      </header>
      {children}
      <SqlDrawer sql={sql} extra={sqlNote} />
    </section>
  );
}

export function MetricCard(props: { m?: MetricResult; title?: string; takeaway?: React.ReactNode; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  return (
    <Card title={props.title ?? props.m?.label ?? ""} takeaway={props.takeaway} origin={props.m?.origin} sql={props.m?.sql}
      className={props.className} actions={props.actions}>
      {props.m?.error ? <ErrorBox msg={props.m.error} /> : props.children}
    </Card>
  );
}

export function Kpi({ label, value, sub, origin, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; origin?: string; tone?: "good" | "bad" | "warn" }) {
  const toneCls = tone === "good" ? "text-scale" : tone === "bad" ? "text-stop" : tone === "warn" ? "text-change" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium uppercase tracking-wide text-stone-500">{label}</span>
        {origin && <Badge origin={origin} />}
      </div>
      <div className={`mt-1 text-2xl font-semibold tnum ${toneCls}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-stone-500">{sub}</div>}
    </div>
  );
}

export function Skeleton({ h = 120 }: { h?: number }) {
  return <div className="skeleton w-full" style={{ height: h }} aria-label="Loading" />;
}
export function ErrorBox({ msg }: { msg: string }) {
  return <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-[13px] text-red-800">Could not load: {msg}</div>;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-md border border-dashed border-line p-4 text-center text-[13px] text-stone-500">{children}</div>;
}

export type Col<T> = { key: string; label: string; render?: (r: T) => React.ReactNode; align?: "right" | "left"; className?: string };
export function Table<T extends Record<string, unknown>>({ rows, cols, empty = "No rows", dense, rowKey }: {
  rows: T[]; cols: Col<T>[]; empty?: string; dense?: boolean; rowKey?: (r: T, i: number) => string;
}) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-[12px] text-stone-500">
            {cols.map((c) => <th key={c.key} scope="col" className={`px-2 py-1.5 ${c.align === "right" ? "text-right" : ""}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i} className="border-b border-line/70 last:border-0 hover:bg-stone-50">
              {cols.map((c) => (
                <td key={c.key} className={`px-2 ${dense ? "py-1" : "py-1.5"} ${c.align === "right" ? "text-right tnum" : ""} ${c.className ?? ""}`}>
                  {c.render ? c.render(r) : String(r[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Button({ children, variant = "primary", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "sun" }) {
  const v = variant === "primary" ? "bg-ink text-white hover:bg-black" : variant === "danger" ? "bg-stop text-white hover:opacity-90"
    : variant === "sun" ? "bg-sun text-ink hover:brightness-95" : "border border-line bg-white hover:bg-stone-50";
  return <button {...p} className={`inline-flex items-center justify-center gap-1 rounded-md px-3 py-1.5 text-[13px] font-medium disabled:opacity-50 ${v} ${p.className ?? ""}`}>{children}</button>;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-[12px] font-medium text-stone-600">{label}{children}</label>;
}
export const inputCls = "rounded-md border border-line bg-white px-2 py-1.5 text-[13px] text-ink";

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {sub && <p className="text-[13px] text-stone-600">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function AskButton({ q, label = "Ask copilot" }: { q: string; label?: string }) {
  return <AskInner q={q} label={label} />;
}
import { useApp } from "./app-state";
function AskInner({ q, label }: { q: string; label: string }) {
  const { askCopilot } = useApp();
  return <button onClick={() => askCopilot(q)} className="rounded-md border border-sun bg-sun-soft px-2 py-1 text-[12px] font-medium hover:bg-sun" title={q}>✦ {label}</button>;
}
