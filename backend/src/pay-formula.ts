import { Decimal } from "decimal.js";

// A deliberately small arithmetic language. No JavaScript or Excel references are executed.
export function evaluatePayFormula(formula: string, variables: Record<string, string>) {
  if (typeof formula !== "string" || formula.length > 500) throw new Error("Invalid formula.");
  const source = formula.trim().replace(/^=/, "").toUpperCase();
  const tokens = source.match(/\d+(?:\.\d+)?|[A-Z_]+|[()+\-*/,]/g) ?? [];
  if (tokens.join("") !== source.replace(/\s/g, "")) throw new Error("Unsupported formula syntax.");
  let i = 0;
  const take = (s: string) => { if (tokens[i] !== s) throw new Error(`Expected ${s}.`); i++; };
  function atom(): Decimal {
    const t = tokens[i++];
    if (t === "-") return atom().negated();
    if (t === "+") return atom();
    if (t === "(") { const v = expression(); take(")"); return v; }
    if (/^\d/.test(t ?? "")) return new Decimal(t);
    if (t in variables) return new Decimal(variables[t]);
    if (["ROUND", "MIN", "MAX"].includes(t)) {
      take("("); const args = [expression()];
      while (tokens[i] === ",") { i++; args.push(expression()); }
      take(")");
      if (t === "ROUND") {
        if (args.length !== 2 || !args[1].isInteger() || args[1].lt(0) || args[1].gt(8)) throw new Error("ROUND needs 0–8 decimal places.");
        return args[0].toDecimalPlaces(args[1].toNumber(), Decimal.ROUND_HALF_UP);
      }
      return t === "MIN" ? Decimal.min(...args) : Decimal.max(...args);
    }
    throw new Error(`Unknown variable or function: ${t ?? "end"}.`);
  }
  function product(): Decimal {
    let v = atom();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++], rhs = atom();
      v = op === "*" ? v.mul(rhs) : v.div(rhs);
    }
    return v;
  }
  function expression(): Decimal {
    let v = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++], rhs = product();
      v = op === "+" ? v.plus(rhs) : v.minus(rhs);
    }
    return v;
  }
  const result = expression();
  if (i !== tokens.length || !result.isFinite() || result.abs().gt("1e15")) throw new Error("Invalid formula result.");
  return result.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
