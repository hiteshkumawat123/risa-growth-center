import { NextResponse } from "next/server";
import { evaluateRules } from "@/lib/server";

export async function POST(req: Request) {
  try {
    const { asOf, scope } = (await req.json()) as { asOf?: string | null; scope?: string };
    return NextResponse.json(await evaluateRules(asOf ?? null, scope));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
