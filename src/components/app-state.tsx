"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { MetricParams } from "@/lib/metrics";

export type Row = Record<string, unknown>;
export type MetricResult = { name: string; label: string; origin: string; sql: string; rows: Row[]; as_of: string | null; error?: string };
export type ScenarioName = "worst" | "base" | "best";

type Toast = { id: number; text: string; kind: "ok" | "err" };

type AppState = {
  asOf: string; setAsOf: (v: string) => void;
  scenario: ScenarioName; setScenario: (v: ScenarioName) => void;
  actor: string; setActor: (v: string) => void;
  version: number; bump: () => void;
  toast: (text: string, kind?: "ok" | "err") => void;
  copilotOpen: boolean; setCopilotOpen: (v: boolean) => void;
  askCopilot: (q: string) => void; pendingQuestion: string | null; clearPending: () => void;
};

const Ctx = createContext<AppState | null>(null);
export const DEFAULT_AS_OF = "2025-04-20";
export const asOfToTs = (d: string) => `${d}T23:59:59+05:30`;

function useStored<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s != null) setV(JSON.parse(s)); } catch { /* storage unavailable */ }
  }, [key]);
  const set = useCallback((nv: T) => { setV(nv); try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* ignore */ } }, [key]);
  return [v, set];
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [asOf, setAsOf] = useStored("gc.asOf", DEFAULT_AS_OF);
  const [scenario, setScenario] = useStored<ScenarioName>("gc.scenario", "base");
  const [actor, setActor] = useStored("gc.actor", "Hitesh Kumawat");
  const [copilotOpen, setCopilotOpen] = useStored("gc.copilotOpen", true);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pendingQuestion, setPending] = useState<string | null>(null);
  const toast = useCallback((text: string, kind: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  const value = useMemo<AppState>(() => ({
    asOf, setAsOf, scenario, setScenario, actor, setActor, version, bump: () => setVersion((v) => v + 1), toast,
    copilotOpen, setCopilotOpen, askCopilot: (q) => { setCopilotOpen(true); setPending(q); }, pendingQuestion, clearPending: () => setPending(null),
  }), [asOf, setAsOf, scenario, setScenario, actor, setActor, version, toast, copilotOpen, setCopilotOpen, pendingQuestion]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`rounded-lg px-4 py-2 text-sm shadow-lg ${t.kind === "ok" ? "bg-ink text-white" : "bg-stop text-white"}`}>{t.text}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

/** Fetch named metrics live. Refetches whenever as-of or any data changes (version bump). */
export function useMetrics(names: string[], params: MetricParams = {}) {
  const { asOf, version } = useApp();
  const [data, setData] = useState<Record<string, MetricResult> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify([names, params, asOf, version]);
  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    fetch("/api/q", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ metrics: names, params, asOf: asOfToTs(asOf) }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; })
      .then((j) => { if (my === seq.current) { setData(j); setError(null); } })
      .catch((e) => { if (my === seq.current) setError(String(e.message || e)); })
      .finally(() => { if (my === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, error, loading };
}

export function usePost<T = unknown>(url: string, body: Record<string, unknown>) {
  const { asOf, version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify([url, body, asOf, version]);
  useEffect(() => {
    let live = true;
    fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, asOf: asOfToTs(asOf) }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; })
      .then((j) => live && (setData(j), setError(null)))
      .catch((e) => live && setError(String(e.message || e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, error };
}

/** Writes go through here: optimistic UI is handled by callers; on success every metric refetches. */
export function useMutate() {
  const { actor, bump, toast } = useApp();
  return useCallback(async (action: string, payload: Record<string, unknown>, okText = "Saved") => {
    const r = await fetch("/api/mutate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, payload, actor }) });
    const j = await r.json().catch(() => ({ ok: false, error: r.statusText }));
    if (!r.ok || !j.ok) { toast(`Save failed: ${j.error ?? r.statusText}`, "err"); bump(); throw new Error(j.error); }
    toast(okText); bump();
    return j.result;
  }, [actor, bump, toast]);
}
