import { describe, expect, it } from "vitest";
import { guardSql } from "@/lib/sqlguard";
import { calculate } from "@/lib/copilot/calc";

describe("read-only SQL guard", () => {
  it("allows a select on views", () => expect(guardSql("select count(*) from v_opportunities where is_open").ok).toBe(true));
  it("allows CTEs over views", () => expect(guardSql("with x as (select * from v_attempts) select count(*) from x").ok).toBe(true));
  it("allows FILTER aggregates", () => expect(guardSql("select count(*) filter (where stage = 'lost') from v_opportunities;").ok).toBe(true));
  for (const bad of [
    "delete from v_opportunities", "select 1; drop table growth.brands", "update v_tasks set status='done'",
    "select * from growth.opportunity_history", "select * from pg_catalog.pg_roles", "select pg_sleep(10)",
    "with d as (delete from growth.tasks returning *) select * from d", "select * from information_schema.tables",
    "select set_config('gc.as_of','2030-01-01',true)",
  ]) it(`rejects: ${bad}`, () => expect(guardSql(bad).ok).toBe(false));
  it("does not trip on keywords inside string literals", () => expect(guardSql("select * from v_tasks where title = 'update deck'").ok).toBe(true));
});

describe("calculator", () => {
  it("evaluates with variables", () => expect(calculate("m / a * 100", { m: 7, a: 224 }).value).toBe(3.125));
  it("win rate excluding in-kind", () => expect(calculate("20 / (58 - 4)").value).toBeCloseTo(0.37037, 4));
  it("division by zero is reported, not NaN", () => expect(calculate("1/0").value).toBeNull());
  it("blocks import", () => expect(() => calculate("import({}, {})")).toThrow());
});
