import { NextResponse } from "next/server";
import { rpc, sql } from "@/lib/db";

type Card = { action_id: string; status?: string; note?: string };
type Msg = { role: string; content: { cards?: Card[] } };

/** Load a thread (with each proposal card's real approval status) or list recent threads. */
export async function POST(req: Request) {
  const { threadId } = (await req.json().catch(() => ({}))) as { threadId?: string };
  try {
    if (!threadId) return NextResponse.json(await rpc("gc_chat_threads", {}));
    const t = await rpc<{ messages: Msg[] }>("gc_chat_load", { p_thread: threadId });
    const ids = t.messages.flatMap((m) => m.content?.cards ?? []).map((c) => c.action_id).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (ids.length) {
      const rows = await sql(`select action_id, status, decided_by from v_pending_actions where action_id in (${ids.map((i) => `'${i}'`).join(",")})`);
      const byId = new Map(rows.map((r) => [String(r.action_id), r]));
      for (const m of t.messages) for (const c of m.content?.cards ?? []) {
        const r = byId.get(c.action_id);
        c.status = r ? String(r.status) : "expired";
        c.note = r ? (r.status === "pending" ? undefined : `${r.status === "approved" ? "Approved" : "Rejected"} by ${String(r.decided_by ?? "")}`)
          : "No longer available (data was reset)";
      }
    }
    return NextResponse.json(t);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
