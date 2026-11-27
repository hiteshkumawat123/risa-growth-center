import { describe, expect, it } from "vitest";
import { evaluate, type Rule } from "@/lib/rules";

const rule: Rule = { rule_id: "R", scope_type: "campaign", scope_id: "SC01", metric: "meetings_per_attempt", metric_label: "Meetings per attempt",
  unit: "ratio", min_n: 5, scale_at: 0.5, hold_at: 0.15, stop_below: 0.05, check_by: "Weekly", action_scale: "scale", action_hold: "hold",
  action_change: "change", action_stop: "stop", data_origin: "assumption" };

describe("decision rules", () => {
  it("cold email 7/224 = 3.1% -> STOP", () => expect(evaluate(rule, 7 / 224, 224).verdict).toBe("STOP"));
  it("warm intros 8/9 = 89% -> SCALE with small-sample flag", () => {
    const r = evaluate(rule, 8 / 9, 9);
    expect(r.verdict).toBe("SCALE");
    expect(r.small_sample).toBe(true);
  });
  it("LinkedIn 10/54 = 18.5% -> HOLD", () => expect(evaluate(rule, 10 / 54, 54).verdict).toBe("HOLD"));
  it("between stop and hold -> CHANGE", () => expect(evaluate(rule, 0.1, 50).verdict).toBe("CHANGE"));
  it("n below minimum -> INSUFFICIENT", () => expect(evaluate(rule, 0.9, 3).verdict).toBe("INSUFFICIENT"));
  it("no value -> NO DATA", () => expect(evaluate(rule, null, null).verdict).toBe("NO DATA"));
  it("reason cites the threshold", () => expect(evaluate(rule, 7 / 224, 224).reason).toMatch(/stop threshold 5\.0%/));
});
