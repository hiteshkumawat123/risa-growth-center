# RISA Sponsorship Growth Center (Challenge B)

**Hitesh Kumawat · IIT Kharagpur** · Live app: https://risa-growth-center-tawny.vercel.app (intro page; the dashboard is at /overview) · Demo script: `DEMO.md` · Eval: `EVAL.md` · Screenshots: `docs/screenshots/`

An analytics dashboard, campaign management tool and embedded AI Growth Analyst for one goal: **maximise sponsorship cash collected before the fest** (Delhi NCR). Every number is computed live from a Postgres database; every write persists, is audited and immediately changes the analytics and the copilot's answers.

| Module (assignment) | Where |
|---|---|
| 1 Measure | **Overview**: funnel prospects → conversations → proposals → signed → cash collected, targets vs actuals (version-aware), campaign KPIs incl. budget / spend / cost per meeting / cost per deal, projected pre-fest cash (S_pre vs floor, run size, T-30 checkpoint) |
| 2 Diagnose | **Diagnose**: ranked scorecard with performing / underperforming flag, bottleneck finder, cold vs warm vs inbound, stuck deals, weekly trend, open → confirm lag, "what changed in the last 7 days", pipeline by owner |
| 3 Decide | **Decide**: rules engine (Scale / Hold / Change / Stop with the threshold shown), value vs effort 2×2, ranked bets, budget reallocation simulator. **Scenario Lab**: sliders for every model input, live outputs, tornado chart |
| 4 Execute | **Campaigns** (CRUD, pause / stop, KPI actuals), **Pipeline** (drag-and-drop Kanban; each move inserts a history row), **Tasks** (Kanban + table, owners, deadlines, overdue / due-this-week), **Payments** (log receipts), **Assumptions** (register, rule thresholds, target versions), **Data** (import workbook, reset, add brand / deal, audit log) |
| 5 Copilot | Right-hand panel on every page. Tool-calling Gemini model over live data, guarded read-only SQL, deterministic calculator, scenario model, rules engine, and `propose_*` actions that only write after a human clicks **Approve** |

Every widget carries an origin badge (**Sourced / Simulated / Assumption / User-entered / Judgement**) and a **View SQL** drawer showing the exact query that produced it.

---

## 1. Research and city choice

**City: Delhi NCR.** Brand and agency headquarters in Gurugram and Noida are a Metro ride away, so deals can be closed in person inside a 12-week window. Dense local businesses (cafés, coaching centres, gyms, beverage distributors) can buy pay-to-book slots on the campus route, and the large college catchment gives sponsors the footfall they pay for. (Assumption, argued in deck slide 1.)

**What the 2025 data says** (all sourced, as of 20 Apr 2025, after cleaning):
- 24 final confirmed partnerships: 20 cash worth ₹20.0L + 4 in-kind worth ₹2.4L. Revised target was 28, so we are 4 short. Qualified brands: 60 vs 55 (target met).
- Cold channels (SC01 email, SC03 LinkedIn, SC06 revival) are **87.0% of attempts but 0 of 33 opportunities ended confirmed** (1 confirmed-then-withdrawn, 6 lost, 26 still open).
- Warm intros book 8 meetings from 9 attempts (89%), creator referrals 15/21, the inbound form 13/18; cold email books 7/224 (3.1%).
- 14 late-stage cold deals worth ₹10.5L are stuck (idle more than 7 days at proposal or negotiation).
- 21 of 25 confirmations landed 9-11 days after the deal opened (median 10.1 days), so a deal opened after T-24 cannot confirm before T-14.
- In the 30 days before the fest, 8 cash deals worth ₹8.2L confirmed. This is the worst-case anchor of the model.

## 2. Data checks (cleaning rules, implemented as SQL views)

| Rule | Implementation | Check on original data |
|---|---|---|
| Dedupe import retries by stable ID | `distinct on (interaction_id / history_id)` in `v_interactions`, `v_qualification_history`, `v_opportunity_history`; raw tables keep the duplicates as given | 953 → 950 events, 434 → 433 qualification rows, 230 → 228 stage rows |
| Latest full state at or before the as-of date; never sum history | `opp_state_asof(ts)`, `brand_qual_asof(ts)`, `targets_asof(ts)` | 24 confirmed, 60 qualified |
| No future leakage | every view filters on `growth.asof()` (as-of picker in the header) | Move the as-of date back to 1 Mar: later stages disappear |
| Cash vs in-kind separate | split columns everywhere; in-kind never counts as cash | 20 cash / 4 in-kind |
| Events vs attempts vs brands | events = interaction_id, attempts = distinct attempt_id, prospects = distinct brand_id | 950 events / 370 attempts / 180 brands |
| Confirmed value is not cash | "Cash collected" counts only logged receipts; shows "Not in dataset" until one is logged | ₹0 logged |
| Activations are associations | `v_activations` carries the caveat; copilot refuses causal claims | 3 activations |
| Confirmed-then-withdrawn is not a win | "final confirmed" = latest stage `partner_confirmed` | O006 excluded |

**Not in the dataset** (the copilot says "the data cannot answer this" and names the field): bank receipts and cash dates, 2025 costs / budgets / spend, payment terms, sponsor tenure, company size or location, causal impact of activations, anything after 20 Apr 2025.

**Two corrections to the build brief** found while checking: the last record is 20 Apr 2025 (qualification history), not 3 Apr, so that is the default as-of date. And "14 stuck deals, ₹10.5L" is reproduced by *late-stage* deals idle more than 7 days; "any open deal idle > 7 days" gives 26 / ₹14.4L, so stuck is defined as late-stage.

## 3. Assumption register

All editable on the **Assumptions** page (values in ₹ lakh unless shown as a share). Basis is from the deck.

| Assumption | Value | Basis |
|---|---|---|
| Fest budget X | 70 | Its 30% floor (₹21.0L) is above all of 2025 signed sponsorship (₹20.0L), so repeating 2025 fails |
| Committed costs K | 26 | Venue, police, security, power, food, stage, permits; budget never falls below K |
| Vendor credit | 50% of X | Vendors bill on credit, settled from fest-day + receivables |
| Participants P | 20% of X | Registrations and stall rent arrive early |
| Sponsor floor F | 30% of X = 21.0 by T-14 | The rest of pre-fest cash |
| Fest-day inflow D | 10% | Tickets + food commission |
| Bad debt b | 10% | No leverage after the fest (1 of 25 confirmations withdrew in 2025) |
| Track A pre-fest share c_A | 0.40 | Brands set terms: ~17.5% upfront + ~27% before the fest |
| Track B pre-fest share c_B | 0.90 | Pay-to-book local slots, 10% slip |
| Slot capacity | 18.5 (46 slots) | 15 titles × 0.5 + 6 arena × 1.0 + 25 partners × 0.2 |
| Track A signed V_A | 8.2 / 40 / 62 | Worst = 2025's final 30 days (sourced); base 2.0× 2025; stretch 3.1× |
| Slot fill | 30% / 60% / 90% | Late start lowers fill |
| T-30 checkpoint | 12 | 46% of 26.0; 64% of 2025 confirmations were in by T-30 and cash trails signing |
| Step-down tiers | 70 / 60 / 45 / 30.2 | ≥12, 9-12, 6-9, < 6 cleared at T-30 |
| 2025 campaign budget / spend | SC01 50k/45k, SC02 10k/8k, SC03 35k/30k, SC04 15k/12k, SC05 30k/25k, SC06 12k/10k | **Simulated** (no cost data); badge shown everywhere |
| Payment schedule | 40% due 7 days after confirmation, 60% on 12 May | **Simulated** from c_A; nothing marked received |

## 4. Calculations

```
S_pre        = c_A·V_A + c_B·fill·cap                      pre-fest sponsor cash
Signed       = V_A + fill·cap
P = 0.20·X,  F = 0.30·X
Liquidity    X ≤ (S_pre + P) / (1 − vendor_credit)        = 2(S_pre + P) at 50% credit
Solvency     X ≤ [Signed + P − b·(Signed − S_pre)] / (1 − D)
Run size     = max(K, min(X, liquidity, solvency))
```

| | Worst | Base | Stretch |
|---|---|---|---|
| Track A pre-fest = 0.40·V_A | 3.28 | 16.0 | 24.8 |
| Track B pre-fest = 0.90·fill·18.5 | 5.00 | 9.99 | 14.99 |
| **S_pre** | **8.3** | **26.0** (1.24× floor) | **39.8** (1.89×) |
| Signed | 13.8 | 51.1 | 78.7 |
| Liquidity cap | 44.6 | 80.0 | 107.6 |
| Solvency cap | 30.2 | 69.5 | 98.6 |
| **Fest we can run** | **30.2** | **69.5** | **70.0** |

Base solvency check: (51.1 + 14 − 0.1 × (51.1 − 26.0)) / 0.9 = (65.1 − 2.51) / 0.9 = 69.5. These are asserted in `tests/scenario.test.ts`.

## 5. Prioritisation framework

Rank by **base pre-fest cash contribution** (because cash before the fest is the objective, not signed value), then check **effort** (person-weeks), **evidence strength** in the 2025 data, **dependencies and overlap**.

| # | Strategy | Pre-fest ₹L base / stretch | Call |
|---|---|---|---|
| S1 | Co-created custom IP (Track A) | 8.0 / 12.0 | Double down |
| S2 | Campus route "Golden Mile" slots (Track B) | 6.8 / 10.1 | Double down |
| S3 | Arena + pouring-rights slots (Track B) | 3.2 / 4.9 | Double down |
| RR | Renewals + inbound (run-rate, not a strategy) | 5.6 / 8.8 | Run |
| S4 | Concert-only sponsors | 2.4 / 4.0 | Pilot |
| S5 | VIP retention lounge | 0 | Reject: ~₹3.5L build cost before any cash |

Scale / change / stop thresholds per strategy (deck slide 3) are rows in `decision_rules`, evaluated live in **Decide**. For 2025 channels: meetings per attempt scale ≥ 50%, hold ≥ 15%, stop < 5% (min n = 5); win rate scale ≥ 60%, hold ≥ 30%, stop < 5% (min n = 5). Result on the original data: **Stop cold email** (3.1% < 5%), Scale warm intros, creators and inbound, Hold LinkedIn and revival on meetings but Stop both on win rate (0 of 12 and 0 of 10 opportunities). The budget rule waits for logged receipts.

## 6. Data model

```mermaid
flowchart LR
  subgraph raw[Raw tables: workbook as given, duplicates kept]
    E[event] --- T[targets]
    B[brands] --- C[sponsor_contacts]
    SC[sponsor_campaigns] --- I[sponsor_interactions]
    Q[brand_qualification]
    O[partner_opportunities] --- H[opportunity_history]
    A[sponsor_activations]
  end
  subgraph app[App tables: every row has data_origin]
    CX[campaigns_ext] --- TK[tasks]
    P[payments] --- AS[assumptions]
    DR[decision_rules] --- AU[audit_log]
    CH[chat_threads / messages / tool_calls] --- PA[pending_actions]
  end
  raw --> V[Clean as-of views: v_interactions, v_attempts, v_opportunities, v_stuck_deals, v_campaign_kpis, v_funnel, v_targets_vs_actuals, ...]
  app --> V
  V --> R[gc_sql: read-only executor as role gc_reader]
  R --> UI[Dashboard + metric registry]
  R --> AI[Copilot tools]
  UI -- writes --> W[gc_* write functions, audited]
  AI -- propose --> PA -- human Approve --> W
  W --> raw
  W --> app
```

- A deal stage change **inserts** a new `opportunity_history` row, stamped at the operating date (the simulated "today", default 20 Apr 2025). History is never edited, so as-of snapshots stay correct.
- Seed copies (`seed_*`) are immutable; **Reset** restores them. **Import** replaces raw tables from an uploaded workbook and the views re-clean automatically.

### Copilot safety

The copilot can only read through `gc_sql`, which is protected in three layers: (1) a TypeScript guard (single SELECT, `v_*` views only, forbidden keywords); (2) the database re-checks keywords, wraps the query in a subquery (so data-modifying CTEs are impossible) and sets the transaction read-only; (3) it runs as role `gc_reader`, which can only SELECT the clean views, with a 3 s timeout and 500-row cap. Writes are only possible through `propose_*` tools, which store a pending action; the change runs from the server-side payload only after a person clicks **Approve**, and is logged with `via = copilot` and `approved_by`. Text inside data (brand names, notes, task titles) is treated as data, not instructions.

## 7. Testing

**Unit tests** (`npm test`, Vitest): 30 passing. They cover the model (worst / base / best match the deck to 0.1L; every slider at min, max, NaN, negative and Infinity stays finite), T-30 step-down tiers, tornado ordering, the rules engine (cold email → STOP, warm intros → SCALE with small-sample flag, LinkedIn → HOLD, insufficient-n, no-data), the SQL guard (9 attack queries rejected, including DML, multi-statement, raw tables, system catalogs, data-modifying CTE, set_config, pg_sleep) and the calculator.

**Metric acceptance on the live database** (original data, as of 20 Apr 2025), all matching:

| Metric | Expected | Live |
|---|---|---|
| Final confirmed | 24 (20 cash ₹20.0L + 4 in-kind ₹2.4L) | 24 (20 / ₹20.0L + 4 / ₹2.4L) |
| Events / attempts | 950 / 370 | 950 / 370 |
| Cold share of events / attempts | 82.3% / 87.0% | 82.3% / 87.0% |
| Meetings per attempt | SC01 7/224 · SC02 8/9 · SC03 10/54 · SC04 13/18 · SC05 15/21 · SC06 7/44 | identical |
| Cold opps | 33: 0 final, 1 withdrawn, 26 open | 33: 0, 1, 26 |
| Qualified → won | 60 → 24 | 60 → 24 |
| Last 30 days pre-fest | 8 cash deals, ₹8.2L | 8, ₹8.2L |
| Stuck (late-stage, idle > 7 d) | 14, ₹10.5L | 14, ₹10.5L, all cold |

**Changed-data tests**: moving 3 stuck deals to Lost on the Pipeline board changes stuck 14 → 11, open cold 26 → 23, the funnel, win rates and the copilot's answer; Reset restores the originals. See `EVAL.md` for the run log.

**Chatbot eval** (in the app at **/eval**): 32 auto-scored questions in 6 categories: 10 metric lookups, 6 calculations, 5 follow-ups, 5 "cannot answer", 4 action requests (must return a card and write nothing before approval, checked against the audit log), 2 prompt injections planted in brand / task data. **Run 1: 29/32 (91%); latest result per case after two fixes: 31/32 (97%).** Details and failures in `EVAL.md`.

## 8. Setup

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # then run supabase/migrations/*.sql once and open /api/admin/seed?token=ADMIN_TOKEN
```

Env vars: `SUPABASE_URL`, `SUPABASE_KEY` (or `SUPABASE_SERVICE_KEY`), `GEMINI_API_KEY`, `GEMINI_MODELS` (comma-separated fallback chain, default `gemini-3.5-flash,gemini-3.8-flash,...`), `ADMIN_TOKEN` (one-time seed). `npm test` runs unit tests; open `/eval` in the running app for the chatbot eval.

## 9. Tools and plans used

- **Next.js 16 (App Router) + TypeScript + Tailwind 4 + Recharts**, deployed on **Vercel Hobby** (auto-deploy from GitHub).
- **Supabase free tier** (Postgres): schema `growth`, SQL views and `gc_*` functions in `supabase/migrations`.
- **Google Gemini (AI Studio free tier)** via the **Vercel AI SDK 7** (`generateText` with tools, multi-step). Model fallback chain because free-tier models are sometimes overloaded.
- **Built with Claude (Anthropic) as a coding agent.** Reused: Next.js scaffold, AI SDK, node-sql-parser, mathjs, SheetJS, react-markdown. Written for this project: the schema, cleaning views, metric registry, model, rules engine, copilot tools and prompt, all pages. Verified: every acceptance number above was re-computed against the live database and independently in pandas from the raw workbook; the model is unit-tested against the deck.

## 10. Known limitations

- 2025 budgets / spend and the payment schedule are **simulated** (the dataset has no costs or receipts); cost-per-meeting and the reallocation simulator are directional and assume linear returns.
- The free Gemini tier is rate-limited and sometimes overloaded; a busy answer says so instead of guessing. Answers take 10-40 s because the model makes several tool calls.
- No login: the name field in the header is recorded on every change (audit log), but anyone with the link can edit. Reset restores the original data.
- The database key is server-side only, but the `gc_*` functions are callable with the project's publishable key; a production version would add Supabase Auth and RLS.
- Prompt injection is mitigated (data treated as data, writes need human approval) but not impossible.
- The 2026 strategies have no activity data yet; their rules show "No data" until KPI actuals are logged on the Campaigns page.
