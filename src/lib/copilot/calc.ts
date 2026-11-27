import { create, all } from "mathjs";

// Sandboxed math evaluator (no import/createUnit/parse of functions). The model must use this for arithmetic.
const math = create(all, {});
const limitedEvaluate = math.evaluate.bind(math);
math.import(
  {
    import: () => { throw new Error("import is disabled"); },
    createUnit: () => { throw new Error("createUnit is disabled"); },
    reviver: () => { throw new Error("reviver is disabled"); },
  },
  { override: true },
);

export function calculate(expression: string, variables: Record<string, number> = {}) {
  if (expression.length > 500) throw new Error("Expression too long");
  if (/\b(import|createUnit|evaluate|parse|simplify|derivative|reviver|compile)\b/.test(expression)) throw new Error("Function not allowed");
  const scope: Record<string, number> = {};
  for (const [k, v] of Object.entries(variables)) if (/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) && Number.isFinite(v)) scope[k] = v;
  const raw = limitedEvaluate(expression, scope);
  const value = typeof raw === "number" ? raw : Number(raw?.toString?.());
  if (!Number.isFinite(value)) return { expression, variables: scope, value: null, note: "Result is not a finite number (check for division by zero)." };
  return { expression, variables: scope, value: Math.round(value * 1e6) / 1e6 };
}
