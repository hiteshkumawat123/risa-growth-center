"use client";
import { Badge, Card, PageHeader, Table } from "@/components/ui";

const ORIGINS = [
  { o: "sourced", d: "Straight from the CampusFest 2025 workbook after cleaning. Facts." },
  { o: "simulated", d: "Demo values the dataset does not contain: 2025 campaign budgets and spend, and the payment tranche schedule. Directional only." },
  { o: "assumption", d: "Plan inputs from the deck (fest budget, pre-fest shares, slot capacity, rule thresholds). Editable on Assumptions." },
  { o: "user_entered", d: "Anything changed in the app: stage moves, tasks, receipts, new brands, edited targets. Logged in the audit trail." },
  { o: "judgement", d: "Effort and evidence ratings used only to prioritise strategies." },
];

const TERMS: [string, string][] = [
  ["Event", "One row in Sponsor interactions (interaction_id), after removing duplicate import retries."],
  ["Outreach attempt", "One attempt_id: the first touch plus its follow-ons. Meetings per attempt = attempts with a meeting held ÷ attempts."],
  ["Prospect", "A brand touched by any interaction (distinct brand_id)."],
  ["Conversation", "A brand that replied, held a meeting, was introduced, or came in through the web form."],
  ["Proposal", "An opportunity that ever reached proposal_sent, negotiating or partner_confirmed."],
  ["Signed / final confirmed", "An opportunity whose latest stage is partner_confirmed. Confirmed-then-withdrawn is not a win."],
  ["Cash vs in-kind", "Always separate. In-kind never counts as cash."],
  ["Cash collected", "Only receipts logged in Payments. confirmed_value_inr is a commitment, not cash; the dataset has no receipts."],
  ["Win rate", "Final confirmed ÷ all opportunities from that campaign."],
  ["Stuck deal", "Open at proposal_sent or negotiating and idle longer than the stuck threshold (default 7 days)."],
  ["Cold / warm / inbound", "Cold = SC01 email, SC03 LinkedIn, SC06 revival. Warm = SC02 introductions, SC05 creator referrals. Inbound = SC04 form."],
  ["As-of date", "Every view shows the latest full state at or before this date, so earlier dates never see later stages."],
  ["Operating date", "The simulated 'today' (default 20 Apr 2025, the last record). New edits are stamped with it."],
  ["S_pre", "Pre-fest sponsor cash = c_A·V_A + c_B·fill·slot capacity. The fest's floor is 30% of the budget by T-14."],
];

const RULES: [string, string][] = [
  ["Dedupe by stable ID", "953 → 950 interactions, 434 → 433 qualification rows, 230 → 228 stage rows. Raw tables keep the duplicates as given."],
  ["Latest state, never summed", "Opportunity and qualification history use the latest full-state row per entity at the as-of date."],
  ["No future leakage", "A later stage is never used for an earlier as-of date."],
  ["History is append-only", "Moving a deal inserts a new history row; nothing is overwritten."],
  ["Activations", "Associations only, not causal uplift."],
];

const MISSING = [
  "Bank receipts and cash dates", "2025 costs, budgets and spend", "Payment terms", "Sponsor tenure",
  "Company size or location", "Causal impact of activations", "Anything after 20 Apr 2025",
];

export default function Definitions() {
  return (
    <div className="space-y-4">
      <PageHeader title="Data & definitions" sub="What each number means, where it comes from, and what the dataset cannot tell us. The source workbook is never overwritten." />
      <Card title="Evidence classes" takeaway="Every widget, table and copilot answer carries one of these badges.">
        <div className="grid gap-2 md:grid-cols-5">
          {ORIGINS.map((x) => (
            <div key={x.o} className="rounded-lg border border-line p-3">
              <Badge origin={x.o} />
              <p className="mt-2 text-[12.5px] leading-snug text-stone-600">{x.d}</p>
            </div>
          ))}
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Definitions">
          <Table rows={TERMS.map(([t, d]) => ({ t, d }))} dense cols={[
            { key: "t", label: "Term", className: "font-medium whitespace-nowrap align-top" },
            { key: "d", label: "Meaning", className: "text-[12.5px]" },
          ]} />
        </Card>
        <div className="space-y-4">
          <Card title="Cleaning rules">
            <ul className="space-y-2 text-[12.5px]">
              {RULES.map(([t, d]) => <li key={t}><b>{t}.</b> <span className="text-stone-600">{d}</span></li>)}
            </ul>
          </Card>
          <Card title="Not in the dataset" takeaway="The copilot says “the data cannot answer this” for these and offers the closest valid metric.">
            <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-stone-600">{MISSING.map((m) => <li key={m}>{m}</li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
