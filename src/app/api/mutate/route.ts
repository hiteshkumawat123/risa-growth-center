import { NextResponse } from "next/server";
import { mutate } from "@/lib/mutations";

/** POST { action, payload, actor } -> result. Every write is audited in the database. */
export async function POST(req: Request) {
  try {
    const { action, payload, actor } = (await req.json()) as { action: string; payload: Record<string, unknown>; actor?: string };
    const result = await mutate(action, payload ?? {}, (actor || "anonymous").slice(0, 80), "ui");
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 });
  }
}
