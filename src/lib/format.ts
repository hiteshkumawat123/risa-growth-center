export const lakh = (inr: unknown, d = 1) => {
  const n = Number(inr);
  if (inr == null || !Number.isFinite(n)) return "—";
  return `₹${(n / 1e5).toFixed(d)}L`;
};
export const inr = (v: unknown) => {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return "—";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
};
export const pct = (v: unknown, d = 1) => {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return "—";
  return `${(n * 100).toFixed(d)}%`;
};
export const num = (v: unknown, d = 0) => {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d });
};
export const ratio = (a: unknown, b: unknown) => {
  const x = Number(a), y = Number(b);
  return y ? x / y : null;
};
export const dateIST = (v: unknown) => {
  if (!v) return "—";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
export const STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed", "lost", "withdrawn"] as const;
export const stageLabel = (s: string) => s.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase());
