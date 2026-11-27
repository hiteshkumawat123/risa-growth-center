"use client";
import { useState } from "react";
import * as XLSX from "xlsx";
import { useApp, useMetrics, useMutate } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton, Table } from "@/components/ui";

const SHEETS: Record<string, string> = {
  "Event": "event", "Targets": "targets", "Brands": "brands", "Sponsor contacts": "sponsor_contacts", "Sponsor campaigns": "sponsor_campaigns",
  "Sponsor interactions": "sponsor_interactions", "Brand qualification": "brand_qualification", "Partner opportunities": "partner_opportunities",
  "Opportunity history": "opportunity_history", "Sponsor activations": "sponsor_activations",
};
const TEAM = [["T01", "Riya Kapoor"], ["T02", "Kabir Shah"], ["T03", "Meera Iyer"], ["T05", "Nisha Rao"]];

/** Workbook datetimes are IST wall-clock; serialize as ISO with +05:30 so Postgres stores the right instant. */
function cell(v: unknown): unknown {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}T${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}+05:30`;
  }
  return v === "" ? null : v;
}

export default function DataPage() {
  const { data, error } = useMetrics(["settings", "audit_log", "brands", "campaigns"]);
  const mutate = useMutate();
  const { toast } = useApp();
  const [busy, setBusy] = useState("");
  const [op, setOp] = useState("");
  const [idle, setIdle] = useState("");
  if (error) return <ErrorBox msg={error} />;
  const s = data?.settings.rows[0];

  async function onFile(f: File) {
    setBusy("Parsing workbook…");
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      const payload: Record<string, unknown[]> = {};
      for (const [sheet, key] of Object.entries(SHEETS)) {
        const name = Object.keys(wb.Sheets).find((n) => n.toLowerCase() === sheet.toLowerCase());
        if (!name) continue;
        payload[key] = (XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null }) as Record<string, unknown>[])
          .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cell(v)])));
      }
      if (!Object.keys(payload).length) throw new Error("No recognised sheets (expected e.g. 'Opportunity history', 'Sponsor interactions')");
      setBusy(`Importing ${Object.keys(payload).length} sheets…`);
      const counts = await mutate("import", payload, "Workbook imported; cleaning views re-applied");
      toast(`Imported: ${Object.entries(counts as Record<string, number>).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    } catch (e) { toast(`Import failed: ${(e as Error).message}`, "err"); }
    finally { setBusy(""); }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Data" sub="Settings, import / reset, manual records, and the audit trail of every change." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Operating settings" origin="assumption" takeaway="New edits are stamped at the operating date (the simulated 'today'). The stuck threshold drives the stuck-deal list.">
          {!s ? <Skeleton h={80} /> : (
            <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); await mutate("set_settings", { operating_at: op ? `${op}T23:59:59+05:30` : null, stuck_idle_days: idle || null }, "Settings saved"); }}>
              <Field label={`Operating date (now ${String(s.operating_at).slice(0, 10)})`}><input type="date" className={inputCls} value={op} onChange={(e) => setOp(e.target.value)} /></Field>
              <Field label={`Stuck after N idle days (now ${String(s.stuck_idle_days)})`}><input type="number" min={0} max={90} className={inputCls} value={idle} onChange={(e) => setIdle(e.target.value)} /></Field>
              <Button type="submit">Save settings</Button>
            </form>
          )}
        </Card>
        <Card title="Import or reset" origin="sourced" takeaway="Import replaces the raw tables for every recognised sheet (duplicates kept as given) and the cleaning views re-run automatically. Reset restores the original workbook and app seed.">
          <div className="space-y-3">
            <label className="block cursor-pointer rounded-md border-2 border-dashed border-line p-3 text-center text-[13px] hover:border-ink">
              <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
              {busy || "Import updated workbook (.xlsx)"}
            </label>
            <Button variant="danger" onClick={async () => {
              if (!window.confirm("Reset ALL data (deals, tasks, campaigns, assumptions, payments) to the original dataset? Your edits will be lost; the audit log is kept.")) return;
              await mutate("reset", {}, "Reset to original dataset");
            }}>Reset to original dataset</Button>
          </div>
        </Card>
        <Card title="Add a brand / opportunity" origin="user_entered" takeaway="Adds a sponsor brand (with a qualification history row) or a new deal starting at prospecting.">
          <AddForms brands={data?.brands.rows ?? []} campaigns={data?.campaigns.rows ?? []} />
        </Card>
      </div>
      <Card title="Audit log" origin="user_entered" sql={data?.audit_log.sql} takeaway="Who changed what, before and after, via the UI or an approved copilot action.">
        {!data ? <Skeleton /> : (
          <Table rows={data.audit_log.rows} dense rowKey={(r) => String(r.audit_id)} empty="No changes yet" cols={[
            { key: "at", label: "When", render: (r) => new Date(String(r.at)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) },
            { key: "actor", label: "Who" },
            { key: "via", label: "Via", render: (r) => r.via === "copilot" ? <span className="rounded bg-sun-soft px-1">✦ copilot</span> : String(r.via) },
            { key: "entity", label: "Entity", render: (r) => `${String(r.entity)} ${String(r.entity_id ?? "")}` },
            { key: "action", label: "Action" },
            { key: "change", label: "Change", className: "max-w-[520px]", render: (r) => <Diff before={r.before} after={r.after} /> },
          ]} />
        )}
      </Card>
    </div>
  );
}

function Diff({ before, after }: { before: unknown; after: unknown }) {
  const b = (before ?? {}) as Record<string, unknown>, a = (after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]) && !["updated_at", "recorded_at", "seq", "history_id", "created_at"].includes(k));
  if (!keys.length) return <span className="text-stone-400">—</span>;
  return <span className="text-[12px]">{keys.slice(0, 5).map((k) => <span key={k} className="mr-2"><b>{k}</b>: {b[k] !== undefined ? <s className="text-stone-400">{String(b[k])}</s> : null} {String(a[k] ?? "∅")}</span>)}</span>;
}

function AddForms({ brands, campaigns }: { brands: Record<string, unknown>[]; campaigns: Record<string, unknown>[] }) {
  const mutate = useMutate();
  const [b, setB] = useState({ brand_name: "", industry: "Food and beverage", owner_id: "T05", qualification_status: "unreviewed" });
  const [o, setO] = useState({ brand_id: "", campaign_id: "N02", proposed_value_inr: "50000", support_type: "cash" });
  return (
    <div className="space-y-3">
      <form className="grid grid-cols-2 gap-2" onSubmit={async (e) => { e.preventDefault(); if (b.brand_name) { await mutate("add_brand", b, `Brand ${b.brand_name} added`); setB({ ...b, brand_name: "" }); } }}>
        <Field label="Brand name"><input required className={inputCls} value={b.brand_name} onChange={(e) => setB({ ...b, brand_name: e.target.value })} /></Field>
        <Field label="Industry"><input className={inputCls} value={b.industry} onChange={(e) => setB({ ...b, industry: e.target.value })} /></Field>
        <Field label="Owner"><select className={inputCls} value={b.owner_id} onChange={(e) => setB({ ...b, owner_id: e.target.value })}>{TEAM.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
        <Field label="Qualification"><select className={inputCls} value={b.qualification_status} onChange={(e) => setB({ ...b, qualification_status: e.target.value })}>{["unreviewed", "engaged", "qualified", "unqualified", "dormant"].map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Button type="submit" className="col-span-2">Add brand</Button>
      </form>
      <form className="grid grid-cols-2 gap-2 border-t border-line pt-3" onSubmit={async (e) => { e.preventDefault(); if (o.brand_id) await mutate("add_opportunity", o, "Opportunity added at prospecting"); }}>
        <Field label="Brand"><select required className={inputCls} value={o.brand_id} onChange={(e) => setO({ ...o, brand_id: e.target.value })}><option value="">Select…</option>{brands.map((x) => <option key={String(x.brand_id)} value={String(x.brand_id)}>{String(x.brand_name)}</option>)}</select></Field>
        <Field label="Campaign"><select className={inputCls} value={o.campaign_id} onChange={(e) => setO({ ...o, campaign_id: e.target.value })}>{campaigns.map((x) => <option key={String(x.campaign_id)} value={String(x.campaign_id)}>{String(x.campaign_id)} {String(x.campaign_name)}</option>)}</select></Field>
        <Field label="Proposed ₹"><input type="number" min={0} className={inputCls} value={o.proposed_value_inr} onChange={(e) => setO({ ...o, proposed_value_inr: e.target.value })} /></Field>
        <Field label="Type"><select className={inputCls} value={o.support_type} onChange={(e) => setO({ ...o, support_type: e.target.value })}><option value="cash">cash</option><option value="in_kind">in_kind</option></select></Field>
        <Button type="submit" className="col-span-2">Add opportunity</Button>
      </form>
      <p className="text-[11px] text-stone-500"><Badge origin="user_entered" /> rows are labelled everywhere they appear.</p>
    </div>
  );
}
