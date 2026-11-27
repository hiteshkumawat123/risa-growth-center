"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useMetrics, type Row } from "@/components/app-state";
import { AskButton, ErrorBox, MetricCard, PageHeader, Skeleton, Table } from "@/components/ui";
import { dateIST, lakh, num, pct, ratio } from "@/lib/format";

type Step = { key: string; label: string; rate: (r: Row) => number | null };
const STEPS: Step[] = [
  { key: "attempt_meeting", label: "Attempt → meeting", rate: (r) => ratio(r.meetings_held, r.attempts) },
  { key: "opp_proposal", label: "Opp → proposal", rate: (r) => ratio(r.proposals, r.opps) },
  { key: "proposal_won", label: "Proposal → won", rate: (r) => ratio(r.confirmed, r.proposals) },
];

export default function Diagnose() {
  const { data, error, loading } = useMetrics(["campaign_kpis", "channel_summary", "stuck_deals", "weekly_trend", "lag", "changes_7d", "owner_pipeline"]);
  if (error) return <ErrorBox msg={error} />;
  const kpis = (data?.campaign_kpis.rows ?? []).filter((r) => Number(r.attempts) > 0);
  const totA = kpis.reduce((s, r) => s + Number(r.attempts), 0);
  const totM = kpis.reduce((s, r) => s + Number(r.meetings_held), 0);
  const bench = totA ? totM / totA : 0;
  const scored = kpis.map((r) => {
    const eff = Number(r.meetings_per_attempt ?? 0);
    const win = r.win_rate == null ? null : Number(r.win_rate);
    return { ...r, eff, win, flag: eff >= bench && (win == null || win > 0) ? "Performing" : "Underperforming" };
  }).sort((a, b) => b.eff - a.eff);

  const bottlenecks = kpis.map((r) => {
    let worst: { step: string; gap: number; rate: number | null; best: number; bestName: string } | null = null;
    for (const s of STEPS) {
      const rates = kpis.map((k) => ({ n: String(k.campaign_name), v: s.rate(k) })).filter((x) => x.v != null) as { n: string; v: number }[];
      if (!rates.length) continue;
      const best = rates.reduce((a, b) => (b.v > a.v ? b : a));
      const v = s.rate(r);
      const gap = best.v - (v ?? 0);
      if (!worst || gap > worst.gap) worst = { step: s.label, gap, rate: v, best: best.v, bestName: best.n };
    }
    return { campaign: String(r.campaign_name), id: String(r.campaign_id), ...worst! };
  });

  const stuck = data?.stuck_deals.rows ?? [];
  const stuckVal = stuck.reduce((s, r) => s + Number(r.proposed_value_inr ?? 0), 0);
  const cold = data?.channel_summary.rows.find((r) => r.channel_class === "cold");
  const lag = data?.lag.rows[0];

  return (
    <div className="space-y-4">
      <PageHeader title="Diagnose performance" sub="Which campaigns work, where the funnel leaks, which deals are stuck, and what changed.">
        <AskButton q="Which of the stuck deals should we close out, and who owns them?" label="Ask about stuck deals" />
      </PageHeader>
      {loading && !data ? <Skeleton h={300} /> : null}
      {data && (
        <>
          <MetricCard m={data.campaign_kpis} title="Campaign scorecard (ranked by meetings per attempt)"
            takeaway={<>Benchmark = blended {pct(bench)} meetings per attempt. Performing = at or above the benchmark and at least one win. Small samples flagged (n &lt; 20).</>}>
            <Table rows={scored as Row[]} dense cols={[
              { key: "rank", label: "#", render: (r) => String(scored.indexOf(r as never) + 1) },
              { key: "campaign_name", label: "Campaign" },
              { key: "channel_class", label: "Class" },
              { key: "attempts", label: "Attempts", align: "right", render: (r) => <>{num(r.attempts)}{Number(r.attempts) < 20 && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">small n</span>}</> },
              { key: "eff", label: "Mtg/attempt", align: "right", render: (r) => pct(r.eff) },
              { key: "opps", label: "Opps", align: "right" },
              { key: "win", label: "Win rate", align: "right", render: (r) => pct(r.win, 0) },
              { key: "confirmed_cash_inr", label: "Cash value", align: "right", render: (r) => lakh(r.confirmed_cash_inr) },
              { key: "flag", label: "Flag", render: (r) => <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.flag === "Performing" ? "bg-teal-50 text-scale" : "bg-red-50 text-stop"}`}>{String(r.flag)}</span> },
            ]} />
          </MetricCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <MetricCard m={data.channel_summary} title="Cold vs warm vs inbound"
              takeaway={cold ? <>Cold channels are {pct(cold.share_of_attempts)} of attempts but {num(cold.confirmed)} of {num(cold.opps)} cold opportunities ended confirmed ({num(cold.withdrawn)} withdrawn, {num(cold.open)} still open).</> : null}>
              <Table rows={data.channel_summary.rows} dense cols={[
                { key: "channel_class", label: "Class" },
                { key: "share_of_events", label: "% events", align: "right", render: (r) => pct(r.share_of_events) },
                { key: "share_of_attempts", label: "% attempts", align: "right", render: (r) => pct(r.share_of_attempts) },
                { key: "meetings_per_attempt", label: "Mtg/attempt", align: "right", render: (r) => pct(r.meetings_per_attempt) },
                { key: "opps", label: "Opps", align: "right" },
                { key: "confirmed", label: "Won", align: "right" },
                { key: "open", label: "Open", align: "right" },
                { key: "confirmed_cash_inr", label: "Cash value", align: "right", render: (r) => lakh(r.confirmed_cash_inr) },
              ]} />
            </MetricCard>
            <MetricCard m={data.campaign_kpis} title="Bottleneck finder"
              takeaway="For each campaign: the step (attempt → meeting, opp → proposal, proposal → won) with the largest gap to the best campaign at that step. Meeting → opp is not used because opportunities are not always linked to a logged meeting.">
              <Table rows={bottlenecks as unknown as Row[]} dense cols={[
                { key: "campaign", label: "Campaign" },
                { key: "step", label: "Weakest step" },
                { key: "rate", label: "Its rate", align: "right", render: (r) => pct(r.rate) },
                { key: "best", label: "Best", align: "right", render: (r) => <span title={String(r.bestName)}>{pct(r.best)}</span> },
                { key: "gap", label: "Gap (pts)", align: "right", render: (r) => (Number(r.gap) * 100).toFixed(0) },
              ]} />
            </MetricCard>
          </div>

          <MetricCard m={data.stuck_deals} title={`Stuck deals: ${stuck.length} worth ${lakh(stuckVal)}`}
            takeaway={<>Open at proposal or negotiation stage and idle more than {String(stuck[0]?.idle_threshold_days ?? 7)} days (threshold set on the Data page). Close out or re-engage.</>}
            actions={<AskButton q="Which of those deals are stuck and who owns them?" label="Explain" />}>
            <Table rows={stuck} dense rowKey={(r) => String(r.opportunity_id)} empty="No stuck deals at this as-of date" cols={[
              { key: "opportunity_id", label: "ID" },
              { key: "brand_name", label: "Brand" },
              { key: "campaign_id", label: "Campaign" },
              { key: "channel_class", label: "Class" },
              { key: "stage", label: "Stage" },
              { key: "owner_name", label: "Owner" },
              { key: "proposed_value_inr", label: "Value", align: "right", render: (r) => lakh(r.proposed_value_inr) },
              { key: "idle_days", label: "Idle days", align: "right", render: (r) => num(r.idle_days, 0) },
              { key: "last_change_at", label: "Last change", render: (r) => dateIST(r.last_change_at) },
            ]} />
          </MetricCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <MetricCard m={data.weekly_trend} title="Weekly trend" takeaway="New outreach attempts, meetings held and first confirmations per week (IST).">
              <div className="h-64" role="img" aria-label="Weekly attempts, meetings and confirmations line chart">
                <ResponsiveContainer>
                  <LineChart data={data.weekly_trend.rows.map((r) => ({ ...r, week: String(r.week_start).slice(5) }))}>
                    <CartesianGrid stroke="#eee" />
                    <XAxis dataKey="week" fontSize={11} />
                    <YAxis fontSize={11} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="attempts" stroke="#1f1f1f" dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="meetings_held" stroke="#0f8a7e" dot={false} strokeWidth={2} />
                    <Line type="monotone" dataKey="confirmations" stroke="#e0a800" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </MetricCard>
            <MetricCard m={data.owner_pipeline} title="Pipeline by owner" takeaway="Who holds the open and stuck value.">
              <div className="h-40">
                <ResponsiveContainer>
                  <BarChart data={data.owner_pipeline.rows} layout="vertical" margin={{ left: 30 }}>
                    <XAxis type="number" fontSize={11} />
                    <YAxis type="category" dataKey="owner_name" fontSize={11} width={90} />
                    <Tooltip />
                    <Bar dataKey="open_deals" fill="#1f1f1f" name="Open deals" />
                    <Bar dataKey="stuck_deals" fill="#c53030" name="Stuck deals" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <Table rows={data.owner_pipeline.rows} dense cols={[
                { key: "owner_name", label: "Owner" },
                { key: "open_deals", label: "Open", align: "right" },
                { key: "stuck_deals", label: "Stuck", align: "right" },
                { key: "open_value_inr", label: "Open value", align: "right", render: (r) => lakh(r.open_value_inr) },
                { key: "confirmed_value_inr", label: "Won value", align: "right", render: (r) => lakh(r.confirmed_value_inr) },
              ]} />
            </MetricCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <MetricCard m={data.lag} title="Lag: deal opened → confirmed"
              takeaway={lag ? <>{num(lag.within_9_to_11_days)} of {num(lag.confirmations)} confirmations took 9-11 days (median {num(lag.median_days, 1)}). A deal opened after T-24 cannot confirm before T-14.</> : null}>
              <Table rows={data.lag.rows} cols={[
                { key: "confirmations", label: "Confirmations", align: "right" },
                { key: "median_days", label: "Median days", align: "right", render: (r) => num(r.median_days, 1) },
                { key: "avg_days", label: "Avg", align: "right" },
                { key: "within_9_to_11_days", label: "9-11 days", align: "right" },
                { key: "min_days", label: "Min", align: "right" },
                { key: "max_days", label: "Max", align: "right" },
              ]} />
            </MetricCard>
            <MetricCard m={data.changes_7d} title="What changed in the last 7 days" takeaway="Stage changes between as-of − 7 days and as-of, computed from history rows (includes your edits).">
              <Table rows={data.changes_7d.rows} dense empty="No stage changes in the last 7 days. Move the as-of date or edit a deal." cols={[
                { key: "opportunity_id", label: "ID" },
                { key: "brand_name", label: "Brand" },
                { key: "stage_7d_ago", label: "Was", render: (r) => String(r.stage_7d_ago ?? "(new)") },
                { key: "stage_now", label: "Now" },
                { key: "owner_name", label: "Owner" },
                { key: "changed_at", label: "When", render: (r) => dateIST(r.changed_at) },
              ]} />
            </MetricCard>
          </div>
        </>
      )}
    </div>
  );
}
