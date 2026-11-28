import Link from "next/link";

const APP_URL = "https://risa-growth-center-tawny.vercel.app/overview";
const REPO_URL = "https://github.com/hiteshkumawat123/risa-growth-center";
const DECK_URL = "/Hitesh_Kumawat_Challenge_B_Deck.pdf";

const NUMBERS = [
  { k: "Fest budget X", v: "₹70.0L", s: "committed costs K ₹26.0L", tag: "Assumption" },
  { k: "Sponsor cash floor", v: "₹21.0L", s: "30% of X, by T-14; above all of 2025 signed (₹20.0L)", tag: "Assumption" },
  { k: "Worst case", v: "₹8.3L", s: "repeats 2025's last month → fest shrinks to ₹30.2L", tag: "Model" },
  { k: "Base case", v: "₹26.0L", s: "1.24× the floor · fest of ₹69.5L", tag: "Model", hi: true },
  { k: "Stretch", v: "₹39.8L", s: "1.89× the floor · full ₹70.0L fest", tag: "Model" },
];

const QUESTIONS = [
  { n: "1", q: "How high can we aim?", a: "Pre-fest sponsor cash, not signed value, decides the fest we can afford. Liquidity and solvency caps turn ₹26.0L of base-case cash into a ₹69.5L fest; a T-30 checkpoint of ₹12.0L cleared cash triggers a budget step-down if missed." },
  { n: "2", q: "Where do we place bets?", a: "Five strategies ranked by base pre-fest cash: co-created custom IP (₹8.0L), Golden Mile route slots (₹6.8L), arena + pouring rights (₹3.2L), concert sponsors as a pilot (₹2.4L), and the VIP lounge rejected. Renewals and inbound run alongside as run-rate." },
  { n: "3", q: "How will we know?", a: "Each bet has a hold, scale, change and stop threshold with a check-by week. The app evaluates those rules live against the data and tells the team what to scale or stop." },
];

const FACTS = [
  ["24 vs 28", "final confirmed partnerships vs the revised target (20 cash worth ₹20.0L + 4 in-kind)"],
  ["87% → 0", "cold channels were 87% of outreach attempts but 0 of their 33 opportunities ended confirmed"],
  ["89% vs 3.1%", "meetings per attempt: warm introductions (8 of 9) vs cold email (7 of 224)"],
  ["14 · ₹10.5L", "late-stage cold deals stuck for more than 7 days"],
];

const MODULES = [
  { href: "/overview", t: "1 · Measure", d: "Funnel from prospects to cash collected, targets vs actuals, campaign KPIs and the projected pre-fest cash position." },
  { href: "/diagnose", t: "2 · Diagnose", d: "Ranked campaign scorecard, bottleneck finder, stuck deals, weekly trend, lag and what changed in the last 7 days." },
  { href: "/decide", t: "3 · Decide", d: "Rules engine (scale, hold, change, stop), value vs effort, reallocation simulator and a Scenario Lab with a tornado chart." },
  { href: "/execute/pipeline", t: "4 · Manage", d: "Campaigns, a drag-and-drop pipeline, tasks with owners and deadlines, and payment receipts. Every change persists and is audited." },
  { href: "/overview", t: "AI Growth Analyst", d: "A copilot on every page that answers only from live data through tools, shows how it computed each number, says when the data cannot answer, and needs your approval before changing anything." },
];

const TESTS = [
  "Ask the copilot: “Why are we behind the revised confirmed-deals target?”, then “Which of those deals are stuck and who owns them?”",
  "Drag a stuck deal to Lost on the Pipeline board, then re-ask. The funnel, stuck count and the answer all change.",
  "Ask something the data cannot answer, e.g. “How much cash was in our bank before the fest?”",
  "Use “Import / reset / audit” to restore the original dataset at any time.",
];

export default function Intro() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-sun text-[13px] font-black">R</span>
            <span className="text-[15px] font-black tracking-tight">RISA</span>
            <span className="ml-2 hidden text-[12.5px] text-stone-500 sm:inline">Growth APM Assignment · Challenge B · Delhi NCR</span>
          </div>
          <a href={APP_URL} className="rounded-md bg-ink px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-black">Open the app →</a>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-10 pt-14">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-stone-500">Challenge B · Sponsorship cash before the fest</p>
          <h1 className="mt-3 text-[44px] font-black leading-[1.05] tracking-tight sm:text-[56px]">Hitesh Kumawat</h1>
          <p className="mt-1 text-[17px] text-stone-600">IIT Kharagpur</p>
          <p className="mt-6 max-w-3xl text-[22px] font-semibold leading-snug">
            A ₹70L fest needs <span className="bg-sun px-1">₹21.0L of sponsor cash</span> before the fest. The base case brings ₹26.0L, 1.24× the floor.
          </p>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-stone-600">
            This is the Sponsorship Growth Center: an analytics dashboard, a campaign management tool and an embedded AI Growth Analyst built on the CampusFest 2025 sponsor dataset, to maximise sponsorship cash collected before the fest in Delhi NCR.
          </p>

          <div className="mt-8 rounded-xl border-2 border-ink bg-white p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-wide text-stone-500">Live app</div>
              <a href={APP_URL} className="mt-1 block break-all text-[17px] font-semibold underline decoration-sun decoration-[3px] underline-offset-4 hover:decoration-ink">
                {APP_URL.replace("https://", "")}
              </a>
              <p className="mt-1 text-[13px] text-stone-500">Every number is computed live from the database; edits persist and update the analytics and the copilot.</p>
            </div>
            <a href={APP_URL} className="mt-4 inline-flex shrink-0 items-center rounded-lg bg-sun px-5 py-3 text-[15px] font-bold hover:brightness-95 sm:mt-0">
              Open the Growth Center →
            </a>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
            <a href={DECK_URL} className="rounded-md border border-line bg-white px-3 py-1.5 hover:border-ink">Read the 3-slide deck (PDF)</a>
            <a href={REPO_URL} className="rounded-md border border-line bg-white px-3 py-1.5 hover:border-ink">Code and README on GitHub</a>
            <a href={`${REPO_URL}/blob/main/DEMO.md`} className="rounded-md border border-line bg-white px-3 py-1.5 hover:border-ink">3-minute demo script</a>
            <a href={`${REPO_URL}/blob/main/EVAL.md`} className="rounded-md border border-line bg-white px-3 py-1.5 hover:border-ink">Evaluation log</a>
          </div>
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-px bg-line sm:grid-cols-5">
            {NUMBERS.map((n) => (
              <div key={n.k} className={`p-5 ${n.hi ? "bg-sun-soft" : "bg-white"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-stone-500">{n.k}</span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] text-amber-800">{n.tag}</span>
                </div>
                <div className="mt-1 text-[28px] font-black tnum">{n.v}</div>
                <div className="text-[12px] leading-snug text-stone-600">{n.s}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-stone-500">The plan in three questions</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {QUESTIONS.map((q) => (
              <div key={q.n} className="rounded-xl border border-line bg-white p-5">
                <div className="grid h-8 w-8 place-items-center rounded-full bg-ink text-[13px] font-bold text-white">{q.n}</div>
                <h3 className="mt-3 text-[17px] font-bold">{q.q}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-stone-600">{q.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto max-w-6xl px-6 py-12">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-stone-400">What the 2025 data says</h2>
            <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {FACTS.map(([v, d]) => (
                <div key={v}>
                  <div className="text-[30px] font-black text-sun tnum">{v}</div>
                  <p className="mt-1 text-[14px] leading-snug text-stone-300">{d}</p>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[12.5px] text-stone-400">Sourced from the dataset after cleaning (duplicate retries removed, latest state per deal, cash and in-kind kept separate), as of 20 Apr 2025.</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-stone-500">What is inside the app</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {MODULES.map((m) => (
              <Link key={m.t} href={m.href} className="group rounded-xl border border-line bg-white p-4 hover:border-ink">
                <div className="text-[15px] font-bold">{m.t} <span className="text-stone-400 group-hover:text-ink">→</span></div>
                <p className="mt-1.5 text-[13px] leading-snug text-stone-600">{m.d}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-14">
          <div className="rounded-xl border border-line bg-white p-6">
            <h2 className="text-[17px] font-bold">Try it in two minutes</h2>
            <ol className="mt-3 space-y-2">
              {TESTS.map((t, i) => (
                <li key={i} className="flex gap-3 text-[14px] leading-relaxed text-stone-700">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sun text-[12px] font-bold">{i + 1}</span>{t}
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[12.5px] text-stone-500">
              Every widget is badged <b>Sourced</b>, <b>Simulated</b>, <b>Assumption</b> or <b>User-entered</b>, with the exact SQL one click away. 2025 budgets, spend and the payment schedule are simulated because the dataset has none.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-6 py-4 text-[12.5px] text-stone-500">
          <span>Hitesh Kumawat · IIT Kharagpur · RISA Labs Growth APM Assignment, Challenge B (Delhi NCR)</span>
          <a href={APP_URL} className="font-semibold text-ink underline underline-offset-2">{APP_URL.replace("https://", "")}</a>
        </div>
      </footer>
    </div>
  );
}
