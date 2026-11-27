"use client";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp, useMetrics, useMutate } from "@/components/app-state";
import { AskButton, Badge, Button, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { inputFor, runScenario, tornado, type ScenarioInput, type ScenarioOutput } from "@/lib/scenario";

const INPUT_KEYS: (keyof ScenarioInput)[] = ["X", "K", "vendor_credit", "P_share", "F_share", "D", "b", "c_A", "c_B", "slot_cap", "V_A", "fill"];
const RANGES: Record<string, { min: number; max: number; step: number; label: string }> = {
  X: { min: 30, max: 100, step: 1, label: "Fest budget X (₹L)" }, K: { min: 10, max: 50, step: 0.5, label: "Committed costs K (₹L)" },
  vendor_credit: { min: 0, max: 0.9, step: 0.05, label: "Vendor credit share" }, P_share: { min: 0, max: 0.5, step: 0.01, label: "Participant fees share P" },
  F_share: { min: 0.05, max: 0.6, step: 0.01, label: "Sponsor floor share F" }, D: { min: 0, max: 0.5, step: 0.01, label: "Fest-day inflow D" },
  b: { min: 0, max: 0.5, step: 0.01, label: "Bad debt b" }, c_A: { min: 0, max: 1, step: 0.05, label: "Track A pre-fest share c_A" },
  c_B: { min: 0, max: 1, step: 0.05, label: "Track B pre-fest share c_B" }, slot_cap: { min: 0, max: 40, step: 0.5, label: "Slot capacity (₹L)" },
  V_A: { min: 0, max: 100, step: 0.5, label: "Track A signed V_A (₹L)" }, fill: { min: 0, max: 1, step: 0.05, label: "Slot fill" },
};
const ASSUMPTION_KEY: Record<string, string> = { V_A: "V_A", fill: "fill" };

export default function ScenarioLab() {
  const { scenario } = useApp();
  const { data, error } = useMetrics(["settings"]);
  const [assumptions, setAssumptions] = useState<Record<string, number> | null>(null);
  const [inp, setInp] = useState<ScenarioInput | null>(null);
  const [output, setOutput] = useState<keyof ScenarioOutput>("S_pre");
  const mutate = useMutate();

  useEffect(() => {
    fetch("/api/scenario", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: scenario }) })
      .then((r) => r.json()).then((j) => { setAssumptions(j.assumptions); setInp(inputFor(j.assumptions, scenario)); });
  }, [scenario, data]);

  const out = useMemo(() => (inp ? runScenario(inp) : null), [inp]);
  const bars = useMemo(() => inp ? tornado(inp, Object.fromEntries(Object.entries(RANGES).map(([k, r]) => [k, { min: r.min, max: r.max }])), output)
    .map((b) => ({ ...b, label: RANGES[b.key]?.label ?? b.key })) : [], [inp, output]);

  if (error) return <ErrorBox msg={error} />;
  if (!inp || !out || !assumptions) return <Skeleton h={500} />;
  const set = (k: keyof ScenarioInput, v: number) => setInp({ ...inp, [k]: v });
  const changed = INPUT_KEYS.filter((k) => Math.abs((inp[k] as number) - (inputFor(assumptions, scenario)[k] as number)) > 1e-9);

  return (
    <div className="space-y-4">
      <PageHeader title="Scenario Lab" sub={`Starts from the "${scenario}" scenario in the assumption register. Sliders are local until you save them. Every extreme stays finite.`}>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setInp(inputFor(assumptions, scenario))}>Reset sliders</Button>
          <Button disabled={!changed.length} onClick={async () => {
            for (const k of changed) {
              const key = scenario === "base" ? (ASSUMPTION_KEY[k] ?? k) : k === "V_A" ? `V_A_${scenario}` : k === "fill" ? `fill_${scenario}` : k;
              await mutate("set_assumption", { key, value: inp[k] }, `Saved ${key}`);
            }
          }}>Save {changed.length || ""} change{changed.length === 1 ? "" : "s"} to register</Button>
          <AskButton q={`Run the ${scenario} scenario and tell me which assumption S_pre is most sensitive to.`} label="Explain sensitivity" />
        </div>
      </PageHeader>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2" title="Inputs" origin="assumption">
          <div className="space-y-2">
            {INPUT_KEYS.map((k) => {
              const r = RANGES[k];
              const v = inp[k] as number;
              return (
                <label key={k} className="grid grid-cols-[1fr_70px] items-center gap-x-2 text-[12.5px]">
                  <span>{r.label}</span><span className="text-right font-semibold tnum">{r.max <= 1 ? `${(v * 100).toFixed(0)}%` : v.toFixed(1)}</span>
                  <input className="col-span-2 accent-ink" type="range" min={r.min} max={r.max} step={r.step} value={v} onChange={(e) => set(k, Number(e.target.value))} aria-label={r.label} />
                </label>
              );
            })}
          </div>
        </Card>
        <div className="space-y-4 xl:col-span-3">
          <Card title="Outputs" origin="assumption" sql={["S_pre = c_A·V_A + c_B·fill·cap", "Signed = V_A + fill·cap", "Liquidity cap = (S_pre + P)/(1 − vendor_credit)",
            "Solvency cap = [Signed + P − b·max(Signed − S_pre, 0)]/(1 − D)", "Run size = max(K, min(X, liquidity, solvency))"]}
            takeaway={<>Pre-fest cash covers the floor {out.floor_coverage.toFixed(2)}× ({out.floor_gap >= 0 ? "surplus" : "shortfall"} ₹{Math.abs(out.floor_gap).toFixed(1)}L). Binding constraint: <b>{out.binding}</b>.</>}>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {([
                ["S_pre (pre-fest cash)", out.S_pre, out.S_pre >= out.F], ["Floor F", out.F, null], ["Signed", out.signed, null], ["P (participants)", out.P, null],
                ["Track A pre-fest", out.track_a_pre, null], ["Track B pre-fest", out.track_b_pre, null], ["Liquidity cap", out.liquidity_cap, null], ["Solvency cap", out.solvency_cap, null],
              ] as [string, number, boolean | null][]).map(([k, v, ok]) => (
                <div key={k} className="rounded-md bg-stone-50 p-2"><div className="text-[11px] text-stone-500">{k}</div>
                  <div className={`text-[17px] font-semibold tnum ${ok === true ? "text-scale" : ok === false ? "text-stop" : ""}`}>₹{v.toFixed(1)}L</div></div>
              ))}
              <div className="col-span-2 rounded-md bg-sun p-2 md:col-span-4"><div className="text-[11px]">Fest we can run</div><div className="text-2xl font-bold tnum">₹{out.run_size.toFixed(1)}L <span className="text-[13px] font-normal">of planned ₹{out.X.toFixed(1)}L</span></div></div>
            </div>
          </Card>
          <Card title="Tornado: what moves the answer most" origin="assumption"
            takeaway={bars[0] ? <>Biggest lever on {String(output)}: <b>{bars[0].label}</b> (range {bars[0].low.toFixed(1)} to +{bars[0].high.toFixed(1)} ₹L around the current value).</> : null}
            actions={<select className="rounded border border-line px-1 text-[12px]" value={String(output)} onChange={(e) => setOutput(e.target.value as keyof ScenarioOutput)} aria-label="Tornado output">
              <option value="S_pre">S_pre</option><option value="run_size">Run size</option><option value="signed">Signed</option></select>}>
            <div className="h-80" role="img" aria-label="Tornado chart of sensitivities">
              <ResponsiveContainer>
                <BarChart data={bars} layout="vertical" stackOffset="sign" margin={{ left: 20 }}>
                  <CartesianGrid stroke="#eee" />
                  <XAxis type="number" fontSize={11} unit="L" />
                  <YAxis type="category" dataKey="label" width={180} fontSize={11} />
                  <Tooltip formatter={(v) => `₹${Number(v).toFixed(2)}L`} />
                  <ReferenceLine x={0} stroke="#1f1f1f" />
                  <Bar dataKey="low" fill="#c53030" name="At slider min" stackId="a" />
                  <Bar dataKey="high" fill="#0f8a7e" name="At slider max" stackId="a" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[12px] text-stone-500">Each input moved to its slider min (red) and max (teal), others held at the current values. <Badge origin="assumption" /></p>
          </Card>
        </div>
      </div>
    </div>
  );
}
