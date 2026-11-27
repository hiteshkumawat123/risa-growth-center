import { NextResponse } from "next/server";
import { rpc } from "@/lib/db";
import { mutate } from "@/lib/mutations";

type Pending = { action_id: string; kind: string; payload: Record<string, Record<string, unknown>[]>; status: string };

/** Human approval for a copilot proposal. The write uses the payload stored server-side, not anything from the browser. */
export async function POST(req: Request) {
  const { actionId, approve, actor } = (await req.json()) as { actionId: string; approve: boolean; actor?: string };
  const who = (actor || "anonymous").slice(0, 80);
  try {
    const a = await rpc<Pending>("gc_decide_action", { p_action_id: actionId, p_approve: !!approve, p_actor: who });
    if (!approve) return NextResponse.json({ ok: true, status: "rejected" });
    const results: unknown[] = [];
    if (a.kind === "create_tasks") {
      for (const t of a.payload.tasks ?? []) results.push(await mutate("upsert_task", { ...t, source: "copilot", approved_by: who }, who, "copilot"));
    } else if (a.kind === "stage_changes") {
      for (const c of a.payload.changes ?? []) results.push(await mutate("stage_change", c, who, "copilot"));
    } else if (a.kind === "campaign_changes") {
      for (const c of a.payload.changes ?? []) results.push(await mutate("upsert_campaign", c, who, "copilot"));
    }
    return NextResponse.json({ ok: true, status: "approved", applied: results.length, results });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 });
  }
}
