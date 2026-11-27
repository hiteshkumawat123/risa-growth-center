import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

export async function POST() {
  try {
    return NextResponse.json(await sql("select * from v_decision_rules order by scope_type, rule_id"));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
