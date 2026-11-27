"use client";
import { useState } from "react";
import { useMetrics, useMutate, type Row } from "@/components/app-state";
import { Badge, Button, Card, ErrorBox, Field, inputCls, PageHeader, Skeleton, Table } from "@/components/ui";

const TEAM = [["T01", "Riya Kapoor"], ["T02", "Kabir Shah"], ["T03", "Meera Iyer"], ["T05", "Nisha Rao"]];
const COLS = ["todo", "doing", "blocked", "done"] as const;

export default function Tasks() {
  const { data, error } = useMetrics(["tasks", "settings"]);
  const mutate = useMutate();
  const [view, setView] = useState<"board" | "table">("board");
  const [f, setF] = useState({ owner: "", when: "", source: "" });
  const [draft, setDraft] = useState({ title: "", owner_id: "T01", due_date: "2025-04-27", priority: "medium", campaign_id: "", opportunity_id: "", description: "" });
  if (error) return <ErrorBox msg={error} />;
  const all = data?.tasks.rows ?? [];
  const rows = all.filter((t) => (!f.owner || t.owner_id === f.owner) && (!f.source || t.source === f.source)
    && (f.when !== "overdue" || t.overdue) && (f.when !== "week" || t.due_this_week));
  const overdue = all.filter((t) => t.overdue).length;
  const week = all.filter((t) => t.due_this_week).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Tasks" sub={`Owners, deadlines and action items. Overdue / due-this-week are relative to the as-of date. ${overdue} overdue · ${week} due this week.`}>
        <div className="flex flex-wrap gap-2">
          <select className={inputCls} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} aria-label="Owner filter"><option value="">All owners</option>{TEAM.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
          <select className={inputCls} value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} aria-label="Due filter"><option value="">Any due date</option><option value="overdue">Overdue</option><option value="week">Due this week</option></select>
          <select className={inputCls} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} aria-label="Source filter"><option value="">Any source</option><option value="manual">Manual</option><option value="copilot">Copilot</option><option value="seed">Seed example</option></select>
          <Button variant="ghost" onClick={() => setView(view === "board" ? "table" : "board")}>{view === "board" ? "Table view" : "Board view"}</Button>
        </div>
      </PageHeader>

      <Card title="New task">
        <form className="grid grid-cols-2 gap-2 md:grid-cols-7" onSubmit={async (e) => {
          e.preventDefault(); if (!draft.title.trim()) return;
          await mutate("upsert_task", { ...draft, campaign_id: draft.campaign_id || null, opportunity_id: draft.opportunity_id || null, source: "manual" }, "Task created");
          setDraft({ ...draft, title: "", description: "", opportunity_id: "" });
        }}>
          <div className="col-span-2"><Field label="Title"><input required className={inputCls} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field></div>
          <Field label="Owner"><select className={inputCls} value={draft.owner_id} onChange={(e) => setDraft({ ...draft, owner_id: e.target.value })}>{TEAM.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label="Due"><input type="date" className={inputCls} value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value })} /></Field>
          <Field label="Priority"><select className={inputCls} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}><option>low</option><option>medium</option><option>high</option></select></Field>
          <Field label="Campaign / deal ID"><input className={inputCls} placeholder="SC01 / O037" value={draft.campaign_id || draft.opportunity_id}
            onChange={(e) => { const v = e.target.value.trim(); setDraft({ ...draft, campaign_id: /^(SC|N)\d/i.test(v) ? v.toUpperCase() : "", opportunity_id: /^(O|UO)\d/i.test(v) ? v.toUpperCase() : "" }); }} /></Field>
          <div className="flex items-end"><Button type="submit">Add task</Button></div>
        </form>
      </Card>

      {!data ? <Skeleton h={300} /> : view === "board" ? (
        <div className="grid gap-3 md:grid-cols-4">
          {COLS.map((c) => (
            <div key={c} className="rounded-xl border border-line bg-stone-50" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); void mutate("upsert_task", { task_id: id, status: c }, `Task → ${c}`); }}>
              <div className="border-b border-line px-3 py-2 text-[13px] font-semibold capitalize">{c} <span className="font-normal text-stone-500">({rows.filter((t) => t.status === c).length})</span></div>
              <div className="flex min-h-24 flex-col gap-2 p-2">
                {rows.filter((t) => t.status === c).map((t) => <TaskCard key={String(t.task_id)} t={t} />)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Card title="All tasks" origin="user_entered" sql={data.tasks.sql}>
          <Table rows={rows} dense rowKey={(r) => String(r.task_id)} cols={[
            { key: "task_id", label: "#" },
            { key: "title", label: "Title" },
            { key: "owner_name", label: "Owner" },
            { key: "due_date", label: "Due", render: (r) => <span className={r.overdue ? "font-semibold text-stop" : ""}>{String(r.due_date ?? "—")}{r.overdue ? " (overdue)" : ""}</span> },
            { key: "status", label: "Status", render: (r) => <StatusSelect t={r} /> },
            { key: "priority", label: "Priority" },
            { key: "link", label: "Linked", render: (r) => String(r.opportunity_id ?? r.campaign_id ?? r.brand_id ?? "—") },
            { key: "source", label: "Source", render: (r) => <>{String(r.source)}{r.approved_by ? <span className="text-stone-500"> · approved by {String(r.approved_by)}</span> : null}</> },
          ]} />
        </Card>
      )}
    </div>
  );
}

function StatusSelect({ t }: { t: Row }) {
  const mutate = useMutate();
  return <select className="rounded border border-line px-1 py-0.5 text-[12px]" value={String(t.status)} aria-label="Task status"
    onChange={(e) => mutate("upsert_task", { task_id: t.task_id, status: e.target.value }, "Status updated")}>{COLS.map((c) => <option key={c}>{c}</option>)}</select>;
}

function TaskCard({ t }: { t: Row }) {
  const mutate = useMutate();
  return (
    <div draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", String(t.task_id))}
      className={`cursor-grab rounded-lg border bg-white p-2 text-[12.5px] shadow-sm ${t.overdue ? "border-stop" : "border-line"}`}>
      <div className="font-medium leading-snug">{String(t.title)}</div>
      {t.description ? <div className="mt-0.5 line-clamp-2 text-[11.5px] text-stone-500">{String(t.description)}</div> : null}
      <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-stone-500">
        <span>{String(t.owner_name ?? "Unassigned")}</span>·<span className={t.overdue ? "font-semibold text-stop" : ""}>due {String(t.due_date ?? "—")}</span>
        {t.priority === "high" && <span className="rounded bg-red-50 px-1 text-stop">high</span>}
        {(t.opportunity_id || t.campaign_id) ? <span className="rounded bg-stone-100 px-1">{String(t.opportunity_id ?? t.campaign_id)}</span> : null}
        {t.source === "copilot" && <span className="rounded bg-sun-soft px-1 text-ink">✦ copilot · {String(t.approved_by ?? "")}</span>}
        {t.source === "seed" && <Badge origin="simulated" title="Seed example task" />}
      </div>
      <div className="mt-1 flex gap-1">
        <StatusSelect t={t} />
        <button className="text-[11px] text-stone-400 hover:text-stop" onClick={() => mutate("delete_task", { task_id: t.task_id }, "Task deleted")} aria-label="Delete task">Delete</button>
      </div>
    </div>
  );
}
