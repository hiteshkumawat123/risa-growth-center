"use client";
import { useMemo, useState } from "react";
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, LabelList } from "recharts";
import { useMetrics, usePost, type Row } from "@/components/app-state";
import { AskButton, Badge, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton, Table, Verdict } from "@/components/ui";
import { num, pct } from "@/lib/format";
import type { RuleResult } from "@/lib/rules";

// Deck slide 2: base pre-fest contribution (₹L), effort in person-weeks, evidence strength. JUDGEMENT / ASSUMPTION, not data.
const STRATEGIES = [
  { code: "S1", id: "N01", name: "Co-created custom IP", base: 8.0, stretch: 12.0, effort: 27, evidence: "Medium: 2025 max deal ₹2L; 0 IP deals yet", decision: "DOUBLE DOWN" },
  { code: "S2", id: "N02", name: "Golden Mile route slots", base: 6.8, stretch: 10.1, effort: 24, evidence: "Low-medium: new local product; pay-to-book", decision: "DOUBLE DOWN" },
  { code: "S3", id: "N03", name: "Arena + pouring rights", base: 3.2, stretch: 4.9, effort: 7, evidence: "Medium: F&B 6 deals, mobility 5 in 2025", decision: "DOUBLE DOWN" },
  { code: "RR", id: "N05", name: "Renewals + inbound (run-rate)", base: 5.6, stretch: 8.8, effort: 8, evidence: "High: 20 paying brands in 2025; inbound 72% meetings", decision: "RUN-RATE" },
  { code: "S4", id: "N04", name: "Concert-only sponsors", base: 2.4, stretch: 4.0, effort: 7, evidence: "Low: untested", decision: "PILOT" },
  { code: "S5", id: "N06", name: "VIP retention lounge", base: 0, stretch: 0, effort: 10, evidence: "Needs ~₹3.5L build cost first", decision: "REJECT" },
];

export default function Decide() {
  const rules = usePost<{ results: RuleResult[]; sql: string[] }>("/api/rules", {});
  const { data, error } = useMetrics(["campaign_kpis", "campaigns"]);
  if (error) return <ErrorBox msg={error} />;
  const status = new Map((data?.campaigns.rows ?? []).map((r) => [String(r.campaign_id), String(r.status)]));
  const results = rules.data?.results ?? [];
  const byScope = ["campaign", "strategy", "budget"].map((s) => ({ s, rows: results.filter((r) => r.scope_type === s) }));

  return (
    <div className="space-y-4">
      <PageHeader title="Support decisions" sub="Rules turn live metrics into Scale / Hold / Change / Stop. Thresholds come from deck slide 3 and are editable on Assumptions.">
        <AskButton q="What should we do? Use the decision rules and cite the thresholds." label="What should we do?" />
      </PageHeader>

      <Card title="Decision rules engine" origin="assumption" sql={rules.data?.sql}
        takeaway={results.length ? <>{results.filter((r) => r.verdict === "STOP").length} STOP · {results.filter((r) => r.verdict === "CHANGE").length} CHANGE · {results.filter((r) => r.verdict === "SCALE").length} SCALE · {results.filter((r) => r.verdict === "NO DATA").length} waiting for data. Metric values are live; thresholds are assumptions.</> : null}>
        {rules.error ? <ErrorBox msg={rules.error} /> : !rules.data ? <Skeleton h={200} /> : (
          <div className="space-y-4">
            {byScope.map(({ s, rows }) => rows.length ? (
              <div key={s}>
                <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-stone-500">{s === "campaign" ? "2025 campaigns" : s === "strategy" ? "2026 strategies" : "Budget"}</h3>
                <Table rows={rows as unknown as Row[]} dense rowKey={(r) => String(r.rule_id)} cols={[
                  { key: "scope_name", label: "Scope" },
                  { key: "metric_label", label: "Metric" },
                  { key: "verdict", label: "Verdict", render: (r) => <Verdict v={String(r.verdict)} /> },
                  { key: "reason", label: "Why", className: "max-w-[420px]", render: (r) => <span className="text-[12.5px]">{String(r.reason)}{(r as unknown as RuleResult).small_sample && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">small n</span>}</span> },
                  { key: "action", label: "Action", className: "max-w-[260px]", render: (r) => <span className="text-[12.5px]">{String(r.action)}</span> },
                ]} />
              </div>
            ) : null)}
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Prioritisation: value vs effort" origin="judgement"
          takeaway="Bubble size = base pre-fest cash. Values and effort from the deck (judgement); status is live from Campaigns.">
          <div className="h-72" role="img" aria-label="Value versus effort scatter of the five strategies">
            <ResponsiveContainer>
              <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 0 }}>
                <CartesianGrid stroke="#eee" />
                <XAxis type="number" dataKey="effort" name="Effort" unit=" pw" fontSize={11} domain={[0, 32]} label={{ value: "Effort (person-weeks)", position: "bottom", fontSize: 11 }} />
                <YAxis type="number" dataKey="base" name="Base pre-fest" unit="L" fontSize={11} domain={[0, 10]} />
                <ZAxis type="number" dataKey="z" range={[60, 600]} />
                <ReferenceLine x={16} stroke="#bbb" strokeDasharray="4 4" />
                <ReferenceLine y={5} stroke="#bbb" strokeDasharray="4 4" />
                <Tooltip />
                <Scatter data={STRATEGIES.map((s) => ({ ...s, z: s.base + 0.5 }))} fill="#ffd23f" stroke="#1f1f1f">
                  <LabelList dataKey="code" position="top" fontSize={11} />
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-4 text-center text-[11px] text-stone-500"><span>Quick wins: top-left</span><span>Big bets: top-right</span><span>Fill-ins: bottom-left</span><span>Money pit: bottom-right</span></div>
        </Card>
        <Card className="xl:col-span-2" title="Ranked bets" origin="judgement" takeaway="Base pre-fest ₹L (stretch). Status is live.">
          <Table rows={STRATEGIES as unknown as Row[]} dense cols={[
            { key: "code", label: "" },
            { key: "name", label: "Strategy" },
            { key: "base", label: "Pre-fest", align: "right", render: (r) => `${Number(r.base).toFixed(1)} (${Number(r.stretch).toFixed(1)})` },
            { key: "decision", label: "Call" },
            { key: "status", label: "Status", render: (r) => status.get(String(r.id)) ?? "—" },
          ]} />
          <p className="mt-2 text-[12px] text-stone-500">Evidence: {STRATEGIES.map((s) => `${s.code} ${s.evidence}`).join(" · ")}</p>
        </Card>
      </div>

      {data ? <Reallocation kpis={data.campaign_kpis.rows.filter((r) => Number(r.season) === 2025)} /> : <Skeleton />}
    </div>
  );
}

function Reallocation({ kpis }: { kpis: Row[] }) {
  const [from, setFrom] = useState("SC01");
  const [to, setTo] = useState("SC02");
  const [amount, setAmount] = useState(20000);
  const capRate = 0.4; // c_A, Track A pre-fest share (assumption)
  const sim = useMemo(() => {
    const f = kpis.find((r) => r.campaign_id === from);
    const t = kpis.find((r) => r.campaign_id === to);
    if (!f || !t) return null;
    const unit = (r: Row) => {
      const spend = Number(r.spend_inr ?? 0), att = Number(r.attempts ?? 0), mtg = Number(r.meetings_held ?? 0);
      const won = Number(r.confirmed_cash ?? 0), val = Number(r.confirmed_cash_inr ?? 0);
      return {
        costPerAttempt: att ? spend / att : null, mpa: att ? mtg / att : 0,
        dealsPerMeeting: mtg ? won / mtg : 0, avgDeal: won ? val / won : null, n: att,
      };
    };
    const uf = unit(f), ut = unit(t);
    const amt = Math.min(amount, Number(f.spend_inr ?? 0));
    const attLost = uf.costPerAttempt ? amt / uf.costPerAttempt : 0;
    // Supply cap: a channel cannot grow beyond 2× its observed attempts (warm intros and referrals are supply-limited).
    const attGainRaw = ut.costPerAttempt ? amt / ut.costPerAttempt : 0;
    const attGain = Math.min(attGainRaw, ut.n);
    const avgDeal = ut.avgDeal ?? uf.avgDeal ?? 100000;
    const mtgDelta = attGain * ut.mpa - attLost * uf.mpa;
    const dealsDelta = attGain * ut.mpa * ut.dealsPerMeeting - attLost * uf.mpa * uf.dealsPerMeeting;
    return { amt, attLost, attGain, mtgDelta, dealsDelta, spreDelta: (dealsDelta * avgDeal * capRate) / 1e5, uf, ut,
      assumedDeal: ut.avgDeal == null, smallN: ut.n < 20 || uf.n < 20, capped: attGainRaw > ut.n };
  }, [kpis, from, to, amount]);
  return (
    <Card title="Budget reallocation simulator" origin="simulated"
      takeaway="Move ₹ between 2025 channels at each channel's observed rates. Spend is simulated (no cost data), so treat outputs as directional. Assumes linear returns, which won't hold for warm intros (supply-limited).">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From"><select className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)}>{kpis.map((r) => <option key={String(r.campaign_id)} value={String(r.campaign_id)}>{String(r.campaign_name)}</option>)}</select></Field>
        <Field label="To"><select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>{kpis.map((r) => <option key={String(r.campaign_id)} value={String(r.campaign_id)}>{String(r.campaign_name)}</option>)}</select></Field>
        <Field label={`Amount: ₹${amount.toLocaleString("en-IN")}`}><input type="range" min={0} max={50000} step={1000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Amount to move" /></Field>
      </div>
      {sim && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-[13px] md:grid-cols-5">
          <Stat k="Moved (capped at source spend)" v={`₹${Math.round(sim.amt).toLocaleString("en-IN")}`} />
          <Stat k="Attempts" v={`−${num(sim.attLost, 0)} / +${num(sim.attGain, 0)}`} />
          <Stat k="Meetings Δ" v={`${sim.mtgDelta >= 0 ? "+" : ""}${num(sim.mtgDelta, 1)}`} />
          <Stat k="Cash deals Δ" v={`${sim.dealsDelta >= 0 ? "+" : ""}${num(sim.dealsDelta, 2)}`} />
          <Stat k="S_pre Δ (×c_A 0.40)" v={`${sim.spreDelta >= 0 ? "+" : ""}₹${sim.spreDelta.toFixed(2)}L`} />
        </div>
      )}
      {sim && <p className="mt-2 text-[12px] text-stone-500">
        Rates used: source {pct(sim.uf.mpa)} mtg/attempt, {pct(sim.uf.dealsPerMeeting)} cash deals/meeting; target {pct(sim.ut.mpa)}, {pct(sim.ut.dealsPerMeeting)}. <Badge origin="sourced" /> rates · <Badge origin="simulated" /> spend
        {sim.assumedDeal && <> · avg deal assumed ₹1.0L <Badge origin="assumption" /></>}{sim.smallN && <> · small sample, directional only</>}{sim.capped && <> · <b>supply-capped</b>: target cannot more than double its {num(sim.ut.n, 0)} observed attempts, so extra ₹ buys nothing</>}
      </p>}
    </Card>
  );
}
function Stat({ k, v }: { k: string; v: string }) {
  return <div className="rounded-md bg-stone-50 p-2"><div className="text-[11px] text-stone-500">{k}</div><div className="text-[15px] font-semibold tnum">{v}</div></div>;
}
