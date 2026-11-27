import { NextResponse } from "next/server";
import { getAssumptions, scenario } from "@/lib/server";
import type { ScenarioName } from "@/lib/scenario";

export async function POST(req: Request) {
  try {
    const { name, asOf } = (await req.json()) as { name?: ScenarioName; asOf?: string | null };
    const [s, a] = await Promise.all([scenario(name ?? "base", {}, asOf ?? null), getAssumptions()]);
    return NextResponse.json({ ...s, assumptionRows: a.rows });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
