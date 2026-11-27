import { NextResponse } from "next/server";
import { rpc } from "@/lib/db";
import workbook from "@/data/workbook.json";

/**
 * One-time bootstrap: loads the original workbook through the same gc_import path as the
 * "Import workbook" button, adds the simulated payment schedule and snapshots everything as the
 * immutable "original dataset" used by Reset. Guarded by a one-time token stored in the database.
 */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!process.env.ADMIN_TOKEN || token !== process.env.ADMIN_TOKEN) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  try {
    const counts = await rpc("gc_import", { p: workbook, p_actor: "seed" });
    const snap = await rpc("gc_finalize_seed", { p_token: token });
    return NextResponse.json({ ok: true, counts, snap });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 });
  }
}
