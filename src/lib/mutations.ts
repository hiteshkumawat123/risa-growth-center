import "server-only";
import { z } from "zod";
import { rpc } from "./db";

const STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed", "lost", "withdrawn"] as const;

export const taskSchema = z.object({
  task_id: z.coerce.number().optional(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullish(),
  campaign_id: z.string().max(12).nullish(),
  opportunity_id: z.string().max(12).nullish(),
  brand_id: z.string().max(12).nullish(),
  owner_id: z.string().max(12).nullish(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  status: z.enum(["todo", "doing", "done", "blocked"]).optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  source: z.enum(["manual", "copilot", "seed"]).optional(),
  approved_by: z.string().max(80).nullish(),
});

export const stageSchema = z.object({
  opportunity_id: z.string().max(12),
  stage: z.enum(STAGES),
  proposed_value_inr: z.coerce.number().min(0).nullish(),
  confirmed_value_inr: z.coerce.number().min(0).nullish(),
  note: z.string().max(500).nullish(),
});

export const campaignSchema = z.object({
  campaign_id: z.string().max(12).nullish(),
  campaign_name: z.string().min(1).max(120).optional(),
  channel: z.string().max(40).nullish(),
  season: z.coerce.number().int().optional(),
  strategy_code: z.string().max(8).nullish(),
  channel_class: z.string().max(12).nullish(),
  track: z.string().max(4).nullish(),
  status: z.enum(["planned", "active", "paused", "stopped", "completed"]).optional(),
  owner_id: z.string().max(12).nullish(),
  budget_inr: z.coerce.number().min(0).nullish(),
  spend_inr: z.coerce.number().min(0).nullish(),
  target_meetings: z.coerce.number().int().min(0).nullish(),
  target_deals: z.coerce.number().int().min(0).nullish(),
  kpi_name: z.string().max(120).nullish(),
  kpi_target: z.coerce.number().nullish(),
  kpi_actual: z.coerce.number().nullish(),
  start_date: z.string().nullish(),
  end_date: z.string().nullish(),
  notes: z.string().max(1000).nullish(),
});

const clean = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;

/** Every write the app can make. Each one writes an audit_log row in the database. */
export async function mutate(action: string, payload: Record<string, unknown>, actor: string, via: "ui" | "copilot" = "ui") {
  switch (action) {
    case "stage_change": {
      const p = stageSchema.parse(payload);
      return rpc("gc_stage_change", { p_opportunity_id: p.opportunity_id, p_stage: p.stage, p_proposed: p.proposed_value_inr ?? null,
        p_confirmed: p.confirmed_value_inr ?? null, p_actor: actor, p_via: via, p_note: p.note ?? null });
    }
    case "upsert_task":
      return rpc("gc_upsert_task", { p: clean(taskSchema.parse(payload)), p_actor: actor, p_via: via });
    case "delete_task":
      return rpc("gc_delete_task", { p_task_id: z.coerce.number().parse(payload.task_id), p_actor: actor, p_via: via });
    case "upsert_campaign":
      return rpc("gc_upsert_campaign", { p: clean(campaignSchema.parse(payload)), p_actor: actor, p_via: via });
    case "log_payment": {
      const p = z.object({ payment_id: z.coerce.number().nullish(), opportunity_id: z.string().max(12).optional(),
        amount_received: z.coerce.number().min(0).nullish(), received_at: z.string().nullish(), amount_due: z.coerce.number().nullish(),
        due_date: z.string().nullish(), tranche: z.coerce.number().nullish(), note: z.string().max(500).nullish() }).parse(payload);
      return rpc("gc_log_payment", { p: { ...p, amount_received: p.amount_received ?? null }, p_actor: actor, p_via: via });
    }
    case "set_assumption": {
      const p = z.object({ key: z.string().max(40), value: z.coerce.number() }).parse(payload);
      return rpc("gc_set_assumption", { p_key: p.key, p_value: p.value, p_actor: actor, p_via: via });
    }
    case "set_rule":
      return rpc("gc_set_rule", { p: z.object({ rule_id: z.string(), scale_at: z.coerce.number().nullish(), hold_at: z.coerce.number().nullish(),
        stop_below: z.coerce.number().nullish(), min_n: z.coerce.number().int().nullish() }).parse(payload), p_actor: actor, p_via: via });
    case "set_target": {
      const p = z.object({ qualified: z.coerce.number().int().min(0), confirmed: z.coerce.number().int().min(0), label: z.string().max(80).nullish() }).parse(payload);
      return rpc("gc_set_target", { p_qualified: p.qualified, p_confirmed: p.confirmed, p_label: p.label ?? null, p_actor: actor, p_via: via });
    }
    case "add_brand":
      return rpc("gc_add_brand", { p: z.object({ brand_name: z.string().min(1).max(80), industry: z.string().max(60).nullish(),
        owner_id: z.string().max(12).nullish(), qualification_status: z.string().nullish(), reason: z.string().max(500).nullish(),
        campaign_id: z.string().nullish() }).parse(payload), p_actor: actor, p_via: via });
    case "add_opportunity":
      return rpc("gc_add_opportunity", { p: z.object({ brand_id: z.string(), campaign_id: z.string().nullish(), support_type: z.enum(["cash", "in_kind"]).optional(),
        proposed_value_inr: z.coerce.number().min(0).nullish(), owner_id: z.string().nullish(), label: z.string().max(80).nullish() }).parse(payload), p_actor: actor, p_via: via });
    case "set_settings":
      return rpc("gc_set_settings", { p: z.object({ operating_at: z.string().nullish(), stuck_idle_days: z.coerce.number().int().min(0).max(90).nullish() }).parse(payload), p_actor: actor, p_via: via });
    case "reset":
      return rpc("gc_reset", { p_actor: actor });
    case "import":
      return rpc("gc_import", { p: payload, p_actor: actor });
    default:
      throw new Error(`Unknown action ${action}`);
  }
}
