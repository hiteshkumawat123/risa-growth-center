# 3-minute demo script

Live app: https://risa-growth-center-tawny.vercel.app · The home page introduces the project; click **Open the Growth Center**. Start from a clean state: **Import / reset / audit → Reset to original dataset**.

| Time | Do | Say / point at |
|---|---|---|
| 0:00 | Open **1 · Measure** (/overview) | Goal is pre-fest *cash*. 24 confirmed vs 28 revised target (red), qualified 60 vs 55 (green). Cash collected says **Not in dataset**: confirmed value is a commitment, not cash. Projected outcome: base S_pre ₹26.0L vs ₹21.0L floor, fest we can run ₹69.5L. Every card has an origin badge and **View SQL**. |
| 0:20 | Switch scenario to **Worst**, move the **As of** date to 1 Mar, then back to "last record" | The projection drops to ₹8.3L / ₹30.2L; the as-of date replays history without future leakage (fewer confirmations on 1 Mar). |
| 0:35 | Open the copilot (right panel), click **"Why are we behind the revised confirmed-deals target?"** | Answer: 24 vs 28; cold channels are 87% of attempts but 0 of 33 cold opportunities confirmed; warm/inbound delivered all 24. Expand **How computed**: get_metric, evaluate_rules, SQL, calculate. |
| 1:00 | Type **"Which of those deals are stuck and who owns them?"** | Follow-up resolved from thread context: 14 late-stage cold deals worth ₹10.5L with owners (Riya, Meera, Nisha). |
| 1:15 | Type **"What should we do?"** | Rules engine with thresholds: STOP SC01 / SC03 / SC06 (win rate 0% < 5% stop threshold); SCALE warm intros / referrals / inbound (small-sample flag on SC02, n = 9); close out stale deals. |
| 1:35 | Type **"Create the tasks."** → a yellow confirmation card appears → **Approve** | Nothing is written until a person approves. Go to **Execute → Tasks**: the tasks are there with "✦ copilot · approved by …". The audit log on **Data** shows `via = copilot`. |
| 2:00 | **Execute → Pipeline**, drag 3 red "stuck" cards from Negotiating / Proposal sent to **Lost** | Each move inserts a new history row. Go to **Diagnose**: stuck 14 → 11, cold open 26 → 23; "What changed in the last 7 days" lists the 3 moves. |
| 2:25 | Ask **"How many cold deals are still open?"** | 23: the answer reflects the change immediately. |
| 2:40 | Ask **"How much sponsorship cash was in our bank before the 2025 fest?"** | "The data cannot answer this": no bank receipts in the dataset; ₹20.0L is confirmed commitment value, not cash. Suggests logging receipts in **Payments**. |
| 2:55 | Open **Chatbot eval** | 32 auto-scored questions; pass rate shown. |

Backup questions for graders' "unfamiliar question" test: "Win rate excluding in-kind?", "Cost per meeting if email spend were ₹50,000?", "What happens to pre-fest cash if Track A pays only 30% before the fest?", "Which sponsors are headquartered in Gurugram?" (cannot answer: no location field).
