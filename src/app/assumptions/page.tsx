"use client";
import { useState } from "react";
import { useMetrics, useMutate, usePost, type Row } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton, Table } from "@/components/ui";

export default function Assumptions() {
  const a = usePost<{ assumptionRows: Row[] }>("/api/scenario", { name: "base" });
  const { data, error } = useMetrics(["targets_vs_actuals"]);
  const mutate = useMutate();
  if (error || a.error) return <ErrorBox msg={error ?? a.error ?? ""} />;
  const t = data?.targets_vs_actuals.rows[0];

  return (
    <div className="space-y-4">
      <PageHeader title="Assumptions, rules & targets" sub="Everything here is NOT in the dataset. Each value has a basis; edits are saved, audited and flow into the model, rules engine and copilot immediately." />
      <Card title="Assumption register" origin="assumption" takeaway="Edit a value and press Enter or Save. The Scenario Lab, Overview projection and copilot's run_scenario all read these.">
        {!a.data ? <Skeleton /> : (
          <Table rows={a.data.assumptionRows} dense rowKey={(r) => String(r.key)} cols={[
            { key: "label", label: "Assumption", render: (r) => <span className="font-medium">{String(r.label)}</span> },
            { key: "value", label: "Value", render: (r) => <EditNum r={r} onSave={(v) => mutate("set_assumption", { key: r.key, value: v }, `${r.label} = ${v}`)} /> },
            { key: "unit", label: "Unit" },
            { key: "basis", label: "Basis (why this number)", className: "max-w-[420px] text-[12px]" },
            { key: "decisions_affected", label: "Affects", className: "text-[12px]" },
            { key: "data_origin", label: "Origin", render: (r) => <Badge origin={String(r.data_origin)} /> },
          ]} />
        )}
      </Card>

      <Card title="Decision-rule thresholds" origin="assumption" takeaway="Scale at ≥ scale threshold · Hold at ≥ hold · Stop below stop threshold · otherwise Change. Ratios are fractions (0.05 = 5%).">
        <RuleEditor />
      </Card>

      <Card title="Targets" origin="sourced" takeaway={t ? `Current: ${t.target_version} (${t.qualified_brands_goal} qualified / ${t.confirmed_partnerships_goal} confirmed). A new version takes effect at the operating date; older versions are kept.` : null}>
        <TargetForm q={Number(t?.qualified_brands_goal ?? 55)} c={Number(t?.confirmed_partnerships_goal ?? 28)} />
      </Card>
    </div>
  );
}

function EditNum({ r, onSave }: { r: Row; onSave: (v: number) => Promise<unknown> }) {
  const [v, setV] = useState(String(r.value));
  const dirty = Number(v) !== Number(r.value);
  return (
    <form className="flex items-center gap-1" onSubmit={async (e) => { e.preventDefault(); if (dirty && Number.isFinite(Number(v))) await onSave(Number(v)); }}>
      <input type="number" step="any" min={r.min_value as number} max={r.max_value as number} value={v} onChange={(e) => setV(e.target.value)} className="w-24 rounded border border-line px-1.5 py-0.5 text-[13px] tnum" aria-label={String(r.label)} />
      {dirty && <button className="rounded bg-ink px-2 py-0.5 text-[11px] text-white">Save</button>}
    </form>
  );
}

function RuleEditor() {
  const rules = usePost<Row[]>("/api/rules-raw", {});
  return rules.data ? <RuleTable rows={rules.data} /> : rules.error ? <ErrorBox msg={rules.error} /> : <Skeleton />;
}

function RuleTable({ rows }: { rows: Row[] }) {
  const mutate = useMutate();
  return (
    <Table rows={rows} dense rowKey={(r) => String(r.rule_id)} cols={[
      { key: "rule_id", label: "Rule" },
      { key: "scope_id", label: "Scope" },
      { key: "metric_label", label: "Metric" },
      ...(["scale_at", "hold_at", "stop_below", "min_n"] as const).map((k) => ({
        key: k, label: k.replace("_", " "),
        render: (r: Row) => <EditNum r={{ ...r, value: r[k], label: `${r.rule_id} ${k}` }} onSave={(v) => mutate("set_rule", { rule_id: r.rule_id, [k]: v }, `${r.rule_id}: ${k} = ${v}`)} />,
      })),
      { key: "check_by", label: "Check by" },
      { key: "data_origin", label: "Origin", render: (r) => <Badge origin={String(r.data_origin)} /> },
    ]} />
  );
}

function TargetForm({ q, c }: { q: number; c: number }) {
  const mutate = useMutate();
  const [v, setV] = useState({ qualified: q, confirmed: c, label: "" });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void mutate("set_target", v, "New target version saved"); }}>
      <Field label="Qualified brands goal"><input type="number" min={0} className={inputCls} value={v.qualified} onChange={(e) => setV({ ...v, qualified: Number(e.target.value) })} /></Field>
      <Field label="Confirmed partnerships goal"><input type="number" min={0} className={inputCls} value={v.confirmed} onChange={(e) => setV({ ...v, confirmed: Number(e.target.value) })} /></Field>
      <Field label="Version label"><input className={inputCls} placeholder="e.g. Stretch plan" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} /></Field>
      <Button type="submit">Save new version</Button>
    </form>
  );
}
