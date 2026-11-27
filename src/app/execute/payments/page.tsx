"use client";
import { useState } from "react";
import { useMetrics, useMutate, type Row } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Kpi, PageHeader, Skeleton, Table } from "@/components/ui";
import { dateIST, lakh } from "@/lib/format";

export default function Payments() {
  const { data, error } = useMetrics(["payments", "cash_collected"]);
  if (error) return <ErrorBox msg={error} />;
  const c = data?.cash_collected.rows[0] ?? {};
  const receipts = Number(c.receipts_logged ?? 0);
  return (
    <div className="space-y-4">
      <PageHeader title="Payments & cash collected" sub="The source data has no bank receipts. Tranches below are a simulated schedule (40% before the fest, 60% after, per c_A). Only receipts you log count as cash collected." />
      <div className="grid gap-3 md:grid-cols-3">
        <Kpi label="Cash collected" origin="user_entered" value={receipts ? lakh(c.cash_received_inr) : "Not in dataset"} tone={receipts ? "good" : "warn"} sub={`${receipts} receipt(s) logged up to the as-of date`} />
        <Kpi label="Scheduled (simulated)" origin="simulated" value={lakh(c.scheduled_due_inr)} sub={`${String(c.payment_rows ?? 0)} tranche rows`} />
        <Kpi label="Rule of the game" value={<span className="text-[15px]">Only bank-cleared cash counts</span>} sub="Confirmed value is a commitment, not cash" />
      </div>
      <Card title="Payment schedule & receipts" origin="mixed" sql={data?.payments.sql}>
        {!data ? <Skeleton /> : (
          <Table rows={data.payments.rows} dense rowKey={(r) => String(r.payment_id)} cols={[
            { key: "payment_id", label: "#" },
            { key: "opportunity_id", label: "Deal" },
            { key: "brand_name", label: "Brand" },
            { key: "stage", label: "Deal stage" },
            { key: "tranche", label: "Tranche" },
            { key: "amount_due", label: "Due", align: "right", render: (r) => lakh(r.amount_due, 2) },
            { key: "due_date", label: "Due date" },
            { key: "amount_received", label: "Received", align: "right", render: (r) => r.amount_received == null ? "—" : lakh(r.amount_received, 2) },
            { key: "received_at", label: "Received at", render: (r) => dateIST(r.received_at) },
            { key: "data_origin", label: "Origin", render: (r) => <Badge origin={String(r.data_origin)} /> },
            { key: "log", label: "", render: (r) => <LogReceipt p={r} /> },
          ]} />
        )}
      </Card>
    </div>
  );
}

function LogReceipt({ p }: { p: Row }) {
  const mutate = useMutate();
  const [v, setV] = useState("");
  if (p.amount_received != null)
    return <button className="text-[12px] text-stone-500 hover:underline" onClick={() => mutate("log_payment", { payment_id: p.payment_id, amount_received: null }, "Receipt cleared")}>Clear</button>;
  return (
    <form className="flex gap-1" onSubmit={async (e) => { e.preventDefault(); await mutate("log_payment", { payment_id: p.payment_id, amount_received: v || p.amount_due }, "Receipt logged"); setV(""); }}>
      <input type="number" min={0} placeholder={String(p.amount_due)} value={v} onChange={(e) => setV(e.target.value)} className="w-24 rounded border border-line px-1 py-0.5 text-[12px]" aria-label="Amount received" />
      <Button type="submit" variant="ghost" className="!px-2 !py-0.5 !text-[12px]">Log</Button>
    </form>
  );
}
