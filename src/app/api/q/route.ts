import { NextResponse } from "next/server";
import { runMetric } from "@/lib/server";
import type { MetricParams } from "@/lib/metrics";

/** POST { metrics: string[], asOf?: string, params?: MetricParams } -> { [name]: MetricResult } */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { metrics: string[]; asOf?: string | null; params?: MetricParams };
    const names = Array.isArray(body.metrics) ? body.metrics.slice(0, 20) : [];
    const results = await Promise.all(names.map((n) => runMetric(n, body.params ?? {}, body.asOf ?? null)));
    return NextResponse.json(Object.fromEntries(results.map((r) => [r.name, r])));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
