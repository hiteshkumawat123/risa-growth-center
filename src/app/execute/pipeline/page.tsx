"use client";
import { useMemo, useState } from "react";
import { useMetrics, useMutate, type Row } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton } from "@/components/ui";
import { lakh, num, STAGES, stageLabel } from "@/lib/format";

export default function Pipeline() {
  const { data, error } = useMetrics(["opportunities", "settings"]);
  const mutate = useMutate();
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Row | null>(null);
  const [filter, setFilter] = useState({ cls: "", owner: "", q: "" });
  const [dragId, setDragId] = useState<string | null>(null);
  const stuckDays = Number(data?.settings.rows[0]?.stuck_idle_days ?? 7);

  const opps = useMemo(() => (data?.opportunities.rows ?? [])
    .map((o): Row => ({ ...o, stage: optimistic[String(o.opportunity_id)] ?? o.stage }))
    .filter((o) => (!filter.cls || o.channel_class === filter.cls) && (!filter.owner || o.owner_name === filter.owner)
      && (!filter.q || `${o.brand_name} ${o.opportunity_id}`.toLowerCase().includes(filter.q.toLowerCase()))), [data, optimistic, filter]);
  const owners = [...new Set((data?.opportunities.rows ?? []).map((o) => String(o.owner_name)))].sort();

  async function move(id: string, stage: string) {
    const o = opps.find((x) => x.opportunity_id === id);
    if (!o || o.stage === stage) return;
    setOptimistic((m) => ({ ...m, [id]: stage }));
    try { await mutate("stage_change", { opportunity_id: id, stage }, `${o.brand_name} → ${stageLabel(stage)}`); }
    catch { /* toast shown; rollback below */ }
    finally { setOptimistic((m) => { const n = { ...m }; delete n[id]; return n; }); }
  }

  if (error) return <ErrorBox msg={error} />;
  return (
    <div className="space-y-4">
      <PageHeader title="Pipeline" sub="Drag a deal to another stage (or use the stage menu on the deal). Each move inserts a new full-state history row; history is never overwritten, so the funnel, targets, stuck-deal list and copilot all update.">
        <div className="flex flex-wrap gap-2">
          <select className={inputCls} value={filter.cls} onChange={(e) => setFilter({ ...filter, cls: e.target.value })} aria-label="Channel class filter">
            <option value="">All classes</option>{["cold", "warm", "inbound", "new"].map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className={inputCls} value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: e.target.value })} aria-label="Owner filter">
            <option value="">All owners</option>{owners.map((o) => <option key={o}>{o}</option>)}
          </select>
          <input className={inputCls} placeholder="Search brand / ID" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} aria-label="Search deals" />
        </div>
      </PageHeader>
      {!data ? <Skeleton h={400} /> : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {STAGES.map((s) => {
            const col = opps.filter((o) => o.stage === s);
            const val = col.reduce((a, o) => a + Number(s === "partner_confirmed" ? o.confirmed_value_inr : o.proposed_value_inr), 0);
            return (
              <div key={s} className={`flex w-60 shrink-0 flex-col rounded-xl border border-line ${dragId ? "bg-sun-soft/40" : "bg-stone-50"}`}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); setDragId(null); void move(id, s); }}
                aria-label={`${stageLabel(s)} column`}>
                <div className="border-b border-line px-3 py-2">
                  <div className="text-[13px] font-semibold">{stageLabel(s)} <span className="font-normal text-stone-500">({col.length})</span></div>
                  <div className="text-[11.5px] text-stone-500 tnum">{lakh(val)}</div>
                </div>
                <div className="flex max-h-[65vh] flex-col gap-2 overflow-y-auto p-2">
                  {col.map((o) => {
                    const stuck = (s === "proposal_sent" || s === "negotiating") && Number(o.idle_days) > stuckDays;
                    return (
                      <div key={String(o.opportunity_id)} draggable tabIndex={0}
                        onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(o.opportunity_id)); setDragId(String(o.opportunity_id)); }}
                        onDragEnd={() => setDragId(null)} onClick={() => setSelected(o)} onKeyDown={(e) => e.key === "Enter" && setSelected(o)}
                        className={`cursor-grab rounded-lg border bg-white p-2 text-[12.5px] shadow-sm hover:border-ink ${stuck ? "border-stop" : "border-line"}`}>
                        <div className="flex items-start justify-between gap-1">
                          <span className="font-medium leading-tight">{String(o.brand_name)}</span>
                          <span className="text-[10.5px] text-stone-400">{String(o.opportunity_id)}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-stone-500">
                          <span>{String(o.campaign_id)} · {String(o.channel_class)}</span>
                          {o.support_type === "in_kind" && <span className="rounded bg-violet-50 px-1 text-violet-700">in-kind</span>}
                          {stuck && <span className="rounded bg-red-50 px-1 font-semibold text-stop">stuck {num(o.idle_days)}d</span>}
                          {o.state_origin === "user_entered" && <Badge origin="user_entered" />}
                        </div>
                        <div className="mt-1 flex justify-between text-[11.5px]"><span>{String(o.owner_name)}</span><b className="tnum">{lakh(s === "partner_confirmed" ? o.confirmed_value_inr : o.proposed_value_inr)}</b></div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {selected && <DealPanel o={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function DealPanel({ o, onClose }: { o: Row; onClose: () => void }) {
  const mutate = useMutate();
  const [stage, setStage] = useState(String(o.stage));
  const [proposed, setProposed] = useState(String(o.proposed_value_inr ?? ""));
  const [confirmed, setConfirmed] = useState(String(o.confirmed_value_inr ?? ""));
  const [receipt, setReceipt] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Card title={`${String(o.brand_name)} · ${String(o.opportunity_id)}`} origin={String(o.state_origin)}
      takeaway={`${String(o.campaign_name)} · ${String(o.support_type)} · owner ${String(o.owner_name)} · idle ${num(o.idle_days)} days`}
      actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      <form className="grid grid-cols-2 gap-3 md:grid-cols-5" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try {
          await mutate("stage_change", { opportunity_id: o.opportunity_id, stage, proposed_value_inr: proposed || null, confirmed_value_inr: stage === "partner_confirmed" ? (confirmed || proposed || null) : null }, "Deal updated");
          onClose();
        } finally { setBusy(false); }
      }}>
        <Field label="Stage"><select className={inputCls} value={stage} onChange={(e) => setStage(e.target.value)}>{STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}</select></Field>
        <Field label="Proposed value ₹"><input type="number" min={0} className={inputCls} value={proposed} onChange={(e) => setProposed(e.target.value)} /></Field>
        <Field label="Confirmed value ₹ (if confirmed)"><input type="number" min={0} className={inputCls} value={confirmed} onChange={(e) => setConfirmed(e.target.value)} /></Field>
        <div className="flex items-end"><Button type="submit" disabled={busy}>Save as new history row</Button></div>
      </form>
      {o.support_type === "cash" && (
        <form className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3" onSubmit={async (e) => {
          e.preventDefault(); if (!receipt) return;
          await mutate("log_payment", { opportunity_id: o.opportunity_id, amount_received: receipt, tranche: 9, note: "Logged from pipeline" }, "Receipt logged"); setReceipt("");
        }}>
          <Field label="Log a cash receipt ₹ (dated at the operating date)"><input type="number" min={1} className={inputCls} value={receipt} onChange={(e) => setReceipt(e.target.value)} /></Field>
          <Button type="submit" variant="sun">Log receipt</Button>
        </form>
      )}
    </Card>
  );
}
