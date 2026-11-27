import { NextResponse } from "next/server";
import { rpc } from "@/lib/db";

export async function POST(req: Request) {
  const { threadId } = (await req.json().catch(() => ({}))) as { threadId?: string };
  try {
    if (threadId) return NextResponse.json(await rpc("gc_chat_load", { p_thread: threadId }));
    return NextResponse.json(await rpc("gc_chat_threads", {}));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
