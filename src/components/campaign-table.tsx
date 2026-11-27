"use client";
import type { Row } from "./app-state";
import { Table } from "./ui";
import { lakh, num, pct } from "@/lib/format";

export function CampaignTable({ rows }: { rows: Row[] }) {
  return (
    <Table rows={rows} dense rowKey={(r) => String(r.campaign_id)} cols={[
      { key: "campaign_id", label: "ID" },
      { key: "campaign_name", label: "Campaign", render: (r) => <span>{String(r.campaign_name)} <span className="text-[11px] text-stone-400">{String(r.season)}</span></span> },
      { key: "channel_class", label: "Class" },
      { key: "status", label: "Status" },
      { key: "attempts", label: "Attempts", align: "right" },
      { key: "meetings_held", label: "Meetings", align: "right" },
      { key: "meetings_per_attempt", label: "Mtg/attempt", align: "right", render: (r) => pct(r.meetings_per_attempt) },
      { key: "opps", label: "Opps", align: "right" },
      { key: "confirmed", label: "Won", align: "right" },
      { key: "win_rate", label: "Win rate", align: "right", render: (r) => pct(r.win_rate, 0) },
      { key: "confirmed_cash_inr", label: "Cash value", align: "right", render: (r) => lakh(r.confirmed_cash_inr) },
      { key: "budget_inr", label: "Budget", align: "right", render: (r) => r.budget_inr == null ? "—" : <span title={`origin: ${r.budget_origin}`}>{lakh(r.budget_inr, 2)}{r.budget_origin === "simulated" ? "*" : ""}</span> },
      { key: "spend_inr", label: "Spend", align: "right", render: (r) => r.spend_inr == null ? "—" : `${lakh(r.spend_inr, 2)}${r.budget_origin === "simulated" ? "*" : ""}` },
      { key: "cost_per_meeting_inr", label: "₹/meeting", align: "right", render: (r) => r.cost_per_meeting_inr == null ? "—" : `₹${num(r.cost_per_meeting_inr)}` },
      { key: "cost_per_cash_deal_inr", label: "₹/cash deal", align: "right", render: (r) => r.cost_per_cash_deal_inr == null ? "—" : `₹${num(r.cost_per_cash_deal_inr)}` },
    ]} />
  );
}
