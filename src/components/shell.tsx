"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp, type ScenarioName } from "./app-state";
import { Copilot } from "./copilot";

const NAV: { href: string; label: string; group?: string }[] = [
  { href: "/overview", label: "1 · Measure" },
  { href: "/diagnose", label: "2 · Diagnose" },
  { href: "/decide", label: "3 · Decide" },
  { href: "/execute/campaigns", label: "Campaigns", group: "4 · Manage" },
  { href: "/execute/pipeline", label: "Pipeline", group: "4 · Manage" },
  { href: "/execute/tasks", label: "Tasks", group: "4 · Manage" },
  { href: "/execute/payments", label: "Payments", group: "4 · Manage" },
  { href: "/scenario", label: "Scenario Lab", group: "Model & data" },
  { href: "/assumptions", label: "Assumptions", group: "Model & data" },
  { href: "/definitions", label: "Data & definitions", group: "Model & data" },
  { href: "/data", label: "Import / reset / audit", group: "Model & data" },
  { href: "/eval", label: "Chatbot eval", group: "Model & data" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { asOf, setAsOf, scenario, setScenario, actor, setActor, copilotOpen, setCopilotOpen } = useApp();
  if (path === "/") return <>{children}</>; // the intro page has no app chrome
  let lastGroup: string | undefined;
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col border-r border-line bg-white md:flex">
        <Link href="/" className="block border-b border-line px-4 py-4 hover:bg-stone-50" aria-label="About this project">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-sun text-[13px] font-black">R</span>
            <span className="text-[15px] font-black tracking-tight">RISA</span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-stone-500">Sponsorship Growth Center<br />Challenge B · Delhi NCR</p>
        </Link>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {NAV.map((n) => {
            const header = n.group && n.group !== lastGroup ? n.group : null;
            lastGroup = n.group;
            const active = path.startsWith(n.href);
            return (
              <div key={n.href}>
                {header && <div className="mt-3 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">{header}</div>}
                <Link href={n.href} aria-current={active ? "page" : undefined}
                  className={`block rounded-md px-2 py-1.5 text-[13.5px] ${n.group ? "pl-4" : ""} ${active ? "bg-sun font-semibold" : "hover:bg-stone-100"}`}>
                  {n.label}
                </Link>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-line px-4 py-3 text-[11.5px] text-stone-500">Hitesh Kumawat · IIT Kharagpur</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-white/95 px-4 py-2 backdrop-blur">
          <nav className="flex gap-1 overflow-x-auto md:hidden" aria-label="Main mobile">
            {NAV.map((n) => <Link key={n.href} href={n.href} className="whitespace-nowrap rounded px-2 py-1 text-[12px] hover:bg-stone-100">{n.label}</Link>)}
          </nav>
          <label className="flex items-center gap-2 text-[12px] text-stone-600">
            As of
            <input type="date" value={asOf} min="2025-01-15" max="2027-12-31" onChange={(e) => e.target.value && setAsOf(e.target.value)}
              className="rounded-md border border-line px-2 py-1 text-[13px] tnum text-ink" aria-label="As-of date" />
          </label>
          <button onClick={() => setAsOf("2025-04-20")} className="text-[12px] text-stone-500 underline-offset-2 hover:underline">last record</button>
          <div className="flex items-center gap-1 text-[12px] text-stone-600" role="radiogroup" aria-label="Scenario">
            Scenario
            {(["worst", "base", "best"] as ScenarioName[]).map((s) => (
              <button key={s} role="radio" aria-checked={scenario === s} onClick={() => setScenario(s)}
                className={`rounded-md px-2 py-1 text-[12px] capitalize ${scenario === s ? "bg-ink text-white" : "border border-line hover:bg-stone-50"}`}>{s}</button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-[12px] text-stone-600">
            You
            <input value={actor} onChange={(e) => setActor(e.target.value)} className="w-36 rounded-md border border-line px-2 py-1 text-[13px]" aria-label="Your name (recorded on every change)" />
          </label>
          <button onClick={() => setCopilotOpen(!copilotOpen)} className="rounded-md bg-sun px-3 py-1.5 text-[13px] font-semibold" aria-expanded={copilotOpen}>
            ✦ Growth Analyst
          </button>
        </header>
        <div className="flex min-w-0 flex-1">
          <main className="min-w-0 flex-1 px-5 py-5">{children}</main>
          {copilotOpen && <Copilot />}
        </div>
      </div>
    </div>
  );
}
