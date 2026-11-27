"use client";
import { useState } from "react";
import { useMetrics, useMutate, type Row } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton, Table } from "@/components/ui";
import { lakh, num, pct } from "@/lib/format";

const TEAM = [["T01", "Riya Kapoor"], ["T02", "Kabir Shah"], ["T03", "Meera Iyer"], ["T05", "Nisha Rao"]];
const EMPTY: Row = { campaign_id: "", campaign_name: "", channel: "", season: 2026, status: "planned", owner_id: "T01", budget_inr: "", spend_inr: "", target_meetings: "", target_deals: "", kpi_name: "", kpi_target: "", kpi_actual: "", track: "A", channel_class: "new", start_date: "", end_date: "", notes: "" };

export default function Campaigns() {
  const { data, error, loading } = useMetrics(["campaign_kpis", "campaigns"]);
  const mutate = useMutate();
  const [edit, setEdit] = useState<Row | null>(null);
  if (error) return <ErrorBox msg={error} />;
  const camps = data?.campaigns.rows ?? [];
  const kpi = new Map((data?.campaign_kpis.rows ?? []).map((r) => [String(r.campaign_id), r]));

  async function save(r: Row) {
    const payload = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== "" && v != null));
    await mutate("upsert_campaign", payload, r.campaign_id ? "Campaign updated" : "Campaign created");
    setEdit(null);
  }
  const setStatus = (r: Row, status: string) => mutate("upsert_campaign", { campaign_id: r.campaign_id, status }, `${r.campaign_name}: ${status}`);

  return (
    <div className="space-y-4">
      <PageHeader title="Campaigns" sub="Create 2026 campaigns, set budget, owner, dates and KPI targets; pause or stop. Logging a strategy's KPI actual drives the decision rules.">
        <Button variant="sun" onClick={() => setEdit({ ...EMPTY })}>+ New campaign</Button>
      </PageHeader>
      {edit && <Editor row={edit} onCancel={() => setEdit(null)} onSave={save} />}
      <Card title="All campaigns" origin="mixed" sql={data?.campaigns.sql}
        takeaway="2025 rows are sourced activity with simulated budgets; 2026 rows are the deck's strategies (assumptions) or your edits.">
        {loading && !data ? <Skeleton /> : (
          <Table rows={camps} dense rowKey={(r) => String(r.campaign_id)} cols={[
            { key: "campaign_id", label: "ID" },
            { key: "campaign_name", label: "Campaign", render: (r) => <span className="font-medium">{String(r.campaign_name)}</span> },
            { key: "season", label: "Season" },
            { key: "status", label: "Status", render: (r) => <StatusPill s={String(r.status)} /> },
            { key: "owner_name", label: "Owner" },
            { key: "budget_inr", label: "Budget", align: "right", render: (r) => r.budget_inr == null ? "—" : lakh(r.budget_inr, 2) },
            { key: "spend_inr", label: "Spend", align: "right", render: (r) => r.spend_inr == null ? "—" : lakh(r.spend_inr, 2) },
            { key: "kpi", label: "KPI (actual / target)", render: (r) => r.kpi_name ? <span className="text-[12px]">{String(r.kpi_name)}: <b>{r.kpi_actual == null ? "—" : num(r.kpi_actual)}</b> / {num(r.kpi_target)}</span>
              : <span className="text-[12px] text-stone-500">{pct(kpi.get(String(r.campaign_id))?.meetings_per_attempt)} mtg/attempt · {num(kpi.get(String(r.campaign_id))?.confirmed)} won</span> },
            { key: "budget_origin", label: "Origin", render: (r) => <Badge origin={String(r.budget_origin)} /> },
            { key: "actions", label: "", render: (r) => (
              <div className="flex gap-1">
                <button className="rounded border border-line px-2 py-0.5 text-[12px] hover:bg-stone-50" onClick={() => setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ""])) })}>Edit</button>
                {r.status !== "active" && r.status !== "completed" && <button className="rounded border border-line px-2 py-0.5 text-[12px] hover:bg-teal-50" onClick={() => setStatus(r, "active")}>Activate</button>}
                {r.status === "active" && <button className="rounded border border-line px-2 py-0.5 text-[12px] hover:bg-amber-50" onClick={() => setStatus(r, "paused")}>Pause</button>}
                {r.status !== "stopped" && r.status !== "completed" && <button className="rounded border border-line px-2 py-0.5 text-[12px] hover:bg-red-50" onClick={() => setStatus(r, "stopped")}>Stop</button>}
              </div>
            ) },
          ]} />
        )}
      </Card>
    </div>
  );
}

function StatusPill({ s }: { s: string }) {
  const c = s === "active" ? "bg-teal-50 text-scale" : s === "paused" ? "bg-amber-50 text-change" : s === "stopped" ? "bg-red-50 text-stop" : "bg-stone-100 text-stone-600";
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold capitalize ${c}`}>{s}</span>;
}

function Editor({ row, onCancel, onSave }: { row: Row; onCancel: () => void; onSave: (r: Row) => Promise<void> }) {
  const [r, setR] = useState<Row>(row);
  const [busy, setBusy] = useState(false);
  const f = (k: string) => ({ value: String(r[k] ?? ""), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setR({ ...r, [k]: e.target.value }) });
  return (
    <Card title={r.campaign_id ? `Edit ${String(r.campaign_name)}` : "New campaign"}>
      <form className="grid grid-cols-2 gap-3 md:grid-cols-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave(r); } finally { setBusy(false); } }}>
        <Field label="Name"><input required className={inputCls} {...f("campaign_name")} /></Field>
        <Field label="Channel"><input className={inputCls} placeholder="local_sales, partnership…" {...f("channel")} /></Field>
        <Field label="Season"><input type="number" className={inputCls} {...f("season")} /></Field>
        <Field label="Status"><select className={inputCls} {...f("status")}>{["planned", "active", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Owner"><select className={inputCls} {...f("owner_id")}>{TEAM.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
        <Field label="Budget ₹"><input type="number" min={0} className={inputCls} {...f("budget_inr")} /></Field>
        <Field label="Spend ₹"><input type="number" min={0} className={inputCls} {...f("spend_inr")} /></Field>
        <Field label="Track"><select className={inputCls} {...f("track")}><option value="A">A · brands set terms</option><option value="B">B · local pay-to-book</option></select></Field>
        <Field label="Target meetings"><input type="number" min={0} className={inputCls} {...f("target_meetings")} /></Field>
        <Field label="Target deals"><input type="number" min={0} className={inputCls} {...f("target_deals")} /></Field>
        <Field label="KPI name"><input className={inputCls} {...f("kpi_name")} /></Field>
        <Field label="KPI target / actual">
          <div className="flex gap-1"><input type="number" className={`${inputCls} w-1/2`} {...f("kpi_target")} aria-label="KPI target" /><input type="number" className={`${inputCls} w-1/2`} {...f("kpi_actual")} aria-label="KPI actual" /></div>
        </Field>
        <Field label="Start"><input type="date" className={inputCls} {...f("start_date")} /></Field>
        <Field label="End"><input type="date" className={inputCls} {...f("end_date")} /></Field>
        <Field label="Notes"><input className={inputCls} {...f("notes")} /></Field>
        <div className="flex items-end gap-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button><Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button></div>
      </form>
    </Card>
  );
}
