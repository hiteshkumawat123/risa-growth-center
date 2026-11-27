"use client";
import { useApp, useMetrics, usePost, type Row } from "@/components/app-state";
import { AskButton, Card, ErrorBox, Kpi, MetricCard, PageHeader, Skeleton, Table } from "@/components/ui";
import { lakh, num, pct, ratio } from "@/lib/format";
import { CampaignTable } from "@/components/campaign-table";

type ScenarioResp = { result: Record<string, number>; checkpoint: { cleared_cash_lakh: number | null; label: string; T30_target_lakh: number; receipts_logged: number } };

export default function Overview() {
  const { scenario } = useApp();
  const { data, error, loading } = useMetrics(["funnel", "funnel_by_campaign", "targets_vs_actuals", "campaign_kpis", "cash_collected", "pre_fest_window"]);
  const sc = usePost<ScenarioResp>("/api/scenario", { name: scenario });
  if (error) return <ErrorBox msg={error} />;
  const f = data?.funnel.rows[0] ?? {};
  const t = data?.targets_vs_actuals.rows[0] ?? {};
  const cash = data?.cash_collected.rows[0] ?? {};
  const receipts = Number(cash.receipts_logged ?? 0);

  const stages = [
    { k: "prospects", label: "Prospects", sub: "brands touched" },
    { k: "conversations", label: "Conversations", sub: "brands replied / met / introduced / inbound" },
    { k: "proposals", label: "Proposals", sub: "opps that reached proposal_sent" },
    { k: "signed", label: "Signed", sub: "latest stage partner_confirmed" },
  ];
  const max = Number(f.prospects ?? 1) || 1;

  return (
    <div className="space-y-4">
      <PageHeader title="Measure performance" sub="Live funnel, targets vs actuals, campaign KPIs and the projected pre-fest cash position. Every figure is recomputed from the database on each change.">
        <AskButton q="Why are we behind the revised confirmed-deals target?" label="Why are we behind target?" />
      </PageHeader>

      {loading && !data ? <Skeleton h={96} /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Signed cash value" origin="sourced" value={lakh(f.signed_cash_inr)}
            sub={<>{num(f.signed_cash)} cash deals · in-kind {lakh(f.signed_in_kind_inr)} ({num(f.signed_in_kind)}) kept separate</>} />
          <Kpi label="Confirmed vs target" origin="sourced" value={<>{num(t.confirmed_actual)} / {num(t.confirmed_partnerships_goal)}</>}
            tone={Number(t.confirmed_gap) >= 0 ? "good" : "bad"} sub={`${t.target_version ?? "—"} · gap ${num(t.confirmed_gap)}`} />
          <Kpi label="Qualified brands vs target" origin="sourced" value={<>{num(t.qualified_actual)} / {num(t.qualified_brands_goal)}</>}
            tone={Number(t.qualified_gap) >= 0 ? "good" : "bad"} sub={`gap ${Number(t.qualified_gap) > 0 ? "+" : ""}${num(t.qualified_gap)}`} />
          <Kpi label="Cash collected" origin="user_entered" value={receipts ? lakh(cash.cash_received_inr) : "Not in dataset"}
            tone={receipts ? undefined : "warn"} sub={receipts ? `${receipts} receipt(s) logged` : "No bank receipts in source data. Log receipts in Payments."} />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-5">
        <MetricCard m={data?.funnel} className="xl:col-span-3" title="Sponsor funnel: prospects → cash"
          takeaway={data ? <>Of {num(f.prospects)} brands touched, {num(f.signed)} signed ({pct(ratio(f.signed, f.prospects))}). Proposal → signed is {pct(ratio(f.signed, f.proposals))}; the leak is upstream.</> : null}>
          {!data ? <Skeleton /> : (
            <div className="space-y-2" role="list">
              {stages.map((s, i) => {
                const v = Number(f[s.k] ?? 0);
                const prev = i ? Number(f[stages[i - 1].k] ?? 0) : null;
                return (
                  <div key={s.k} role="listitem" className="grid grid-cols-[150px_1fr_120px] items-center gap-3">
                    <div><div className="text-[13px] font-medium">{s.label}</div><div className="text-[11px] text-stone-500">{s.sub}</div></div>
                    <div className="h-6 rounded bg-stone-100"><div className="h-6 rounded bg-sun" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></div>
                    <div className="text-right tnum text-[13px]"><b>{num(v)}</b>{prev != null && <span className="text-stone-500"> · {pct(ratio(v, prev), 0)} of prev</span>}</div>
                  </div>
                );
              })}
              <div className="grid grid-cols-[150px_1fr_120px] items-center gap-3">
                <div><div className="text-[13px] font-medium">Cash collected</div><div className="text-[11px] text-stone-500">logged receipts only</div></div>
                <div className="text-[12px] text-change">{receipts ? `${lakh(cash.cash_received_inr)} received` : "Not in dataset: confirmed value is a commitment, not cash. Log receipts to track this stage."}</div>
                <div className="text-right tnum text-[13px]"><b>{receipts ? lakh(cash.cash_received_inr) : "—"}</b></div>
              </div>
            </div>
          )}
        </MetricCard>

        <Card className="xl:col-span-2" title="Projected outcome (model)" origin="assumption" takeaway={`Scenario: ${scenario}. Pre-fest sponsor cash vs the ₹${sc.data?.result.F?.toFixed(1) ?? "—"}L floor, and the fest we can afford.`}
          sql={["S_pre = c_A·V_A + c_B·fill·cap", "Liquidity cap = (S_pre + P)/(1 − vendor credit) · Solvency cap = [Signed + P − b(Signed − S_pre)]/(1 − D)", "Run size = max(K, min(X, caps))"]}>
          {!sc.data ? (sc.error ? <ErrorBox msg={sc.error} /> : <Skeleton />) : (
            <div className="grid grid-cols-2 gap-2 text-[13px]">
              {[
                ["Pre-fest cash S_pre", `₹${sc.data.result.S_pre.toFixed(1)}L`, sc.data.result.S_pre >= sc.data.result.F ? "text-scale" : "text-stop"],
                ["Floor F (by T-14)", `₹${sc.data.result.F.toFixed(1)}L`, ""],
                ["Floor coverage", `${sc.data.result.floor_coverage.toFixed(2)}×`, sc.data.result.floor_coverage >= 1 ? "text-scale" : "text-stop"],
                ["Signed sponsorship", `₹${sc.data.result.signed.toFixed(1)}L`, ""],
                ["Fest we can run", `₹${sc.data.result.run_size.toFixed(1)}L`, ""],
                ["Binding constraint", String(sc.data.result.binding), ""],
              ].map(([k, v, c]) => (
                <div key={k} className="rounded-md bg-stone-50 p-2"><div className="text-[11px] text-stone-500">{k}</div><div className={`text-[16px] font-semibold tnum ${c}`}>{v}</div></div>
              ))}
              <div className="col-span-2 rounded-md border border-line p-2 text-[12px]">
                <b>T-30 checkpoint (₹{sc.data.checkpoint.T30_target_lakh}L cleared):</b> {sc.data.checkpoint.label}
              </div>
            </div>
          )}
        </Card>
      </div>

      <MetricCard m={data?.campaign_kpis} title="Campaign KPIs"
        takeaway={data ? kpiTakeaway(data.campaign_kpis.rows) : null}>
        {!data ? <Skeleton /> : <CampaignTable rows={data.campaign_kpis.rows} />}
      </MetricCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <MetricCard m={data?.funnel_by_campaign} title="Funnel by campaign" takeaway="Prospects and conversations are brands; proposals and signed are opportunities, attributed to the originating campaign.">
          {!data ? <Skeleton /> : (
            <Table rows={data.funnel_by_campaign.rows} dense cols={[
              { key: "campaign_name", label: "Campaign" },
              { key: "channel_class", label: "Class" },
              { key: "prospects", label: "Prospects", align: "right" },
              { key: "conversations", label: "Conv.", align: "right" },
              { key: "proposals", label: "Proposals", align: "right" },
              { key: "signed", label: "Signed", align: "right" },
              { key: "confirmed_cash_inr", label: "Cash value", align: "right", render: (r) => lakh(r.confirmed_cash_inr) },
            ]} />
          )}
        </MetricCard>
        <MetricCard m={data?.pre_fest_window} title="Last 30 days before the fest" takeaway="The worst-case anchor of the model: what the final month delivered in 2025.">
          {!data ? <Skeleton /> : (
            <Table rows={data.pre_fest_window.rows} cols={[
              { key: "support_type", label: "Type" },
              { key: "deals", label: "Deals", align: "right" },
              { key: "value_inr", label: "Value", align: "right", render: (r) => lakh(r.value_inr) },
            ]} empty="No confirmations in the 30 days before the fest at this as-of date" />
          )}
        </MetricCard>
      </div>
    </div>
  );
}

function kpiTakeaway(rows: Row[]) {
  const y25 = rows.filter((r) => Number(r.season) === 2025 && Number(r.attempts) > 0);
  if (!y25.length) return null;
  const best = [...y25].sort((a, b) => Number(b.meetings_per_attempt) - Number(a.meetings_per_attempt))[0];
  const worst = [...y25].sort((a, b) => Number(a.meetings_per_attempt) - Number(b.meetings_per_attempt))[0];
  return <>{String(best.campaign_name)} books {pct(best.meetings_per_attempt)} meetings per attempt; {String(worst.campaign_name)} only {pct(worst.meetings_per_attempt)} on {num(worst.attempts)} attempts. Budget and spend for 2025 are simulated.</>;
}

