export type Allowance = { label: string; kind: "PERCENT" | "FIXED"; value: string; base: "GROSS" | "BASE"; cap: string; source: string };
export type Contribution = { scheme: "PF" | "ESI"; basis: "BASE" | "GROSS"; employeeRate: string; employerRate: string;
  cap: string; rounding: "PAISE" | "NEAREST_RUPEE" | "CEIL_RUPEE"; scope: "ALL" | "CODES"; codes: string; source: string };

export function PayExtrasFields({ allowances, setAllowances, contributions, setContributions, changed }: {
  allowances: Allowance[]; setAllowances: (a: Allowance[]) => void;
  contributions: Contribution[]; setContributions: (c: Contribution[]) => void; changed: () => void;
}) {
  const changeA = (i: number, patch: Partial<Allowance>) => {
    setAllowances(allowances.map((a, n) => n === i ? { ...a, ...patch } : a)); changed();
  };
  const changeC = (i: number, patch: Partial<Contribution>) => {
    setContributions(contributions.map((c, n) => n === i ? { ...c, ...patch } : c)); changed();
  };
  const number = (value: string, update: (v: string) => void, max?: number, required = true) =>
    <input type="number" min="0" max={max} step=".0001" value={value} required={required} onChange={e => update(e.target.value)} />;
  return <>
    <details><summary>Bonuses and allowances</summary>
      <p>These amounts are added to the gross formula result. Percentage bases use hourly base or gross before allowances.</p>
      {allowances.map((a, i) => <div className="formula-fields" key={i}>
        <label>Name<input required value={a.label} onChange={e => changeA(i, { label: e.target.value })} /></label>
        <label>Type<select value={a.kind} onChange={e => changeA(i, { kind: e.target.value as Allowance["kind"] })}>
          <option value="FIXED">Fixed amount</option><option value="PERCENT">Percentage</option></select></label>
        <label>{a.kind === "FIXED" ? "Amount (₹)" : "Percent"}{number(a.value, value => changeA(i, { value }), a.kind === "PERCENT" ? 100 : undefined)}</label>
        <label>Basis<select value={a.base} onChange={e => changeA(i, { base: e.target.value as Allowance["base"] })}>
          <option value="BASE">Hourly base</option><option value="GROSS">Gross before allowances</option></select></label>
        <label>Maximum basis (optional){number(a.cap, cap => changeA(i, { cap }), undefined, false)}</label>
        <label>Rule source<input required value={a.source} onChange={e => changeA(i, { source: e.target.value })} /></label>
        <button type="button" className="outline" onClick={() => { setAllowances(allowances.filter((_, n) => n !== i)); changed(); }}>Remove</button>
      </div>)}
      <button type="button" className="outline" disabled={allowances.length >= 20} onClick={() => {
        setAllowances([...allowances, { label: "", kind: "FIXED", value: "", base: "BASE", cap: "", source: "" }]); changed();
      }}>Add bonus or allowance</button>
    </details>
    <details><summary>PF and ESI contributions</summary>
      <p>Confirm the applicable workers, wage basis, rates, cap and rounding from your reviewed rules. Employer shares are recorded separately from take-home pay.</p>
      {contributions.map((c, i) => <div className="formula-fields" key={i}>
        <label>Scheme<select value={c.scheme} onChange={e => changeC(i, { scheme: e.target.value as Contribution["scheme"] })}>
          <option value="PF">PF</option><option value="ESI">ESI</option></select></label>
        <label>Wage basis<select value={c.basis} onChange={e => changeC(i, { basis: e.target.value as Contribution["basis"] })}>
          <option value="BASE">Hourly base</option><option value="GROSS">Gross including allowances</option></select></label>
        <label>Employee rate (%) {number(c.employeeRate, employeeRate => changeC(i, { employeeRate }), 100)}</label>
        <label>Employer rate (%) {number(c.employerRate, employerRate => changeC(i, { employerRate }), 100)}</label>
        <label>Contribution basis cap (optional) {number(c.cap, cap => changeC(i, { cap }), undefined, false)}</label>
        <label>Rounding<select value={c.rounding} onChange={e => changeC(i, { rounding: e.target.value as Contribution["rounding"] })}>
          <option value="PAISE">Two decimal places</option><option value="NEAREST_RUPEE">Nearest rupee</option><option value="CEIL_RUPEE">Round up to rupee</option></select></label>
        <label>Applies to<select value={c.scope} onChange={e => changeC(i, { scope: e.target.value as Contribution["scope"] })}>
          <option value="CODES">Selected worker IDs</option><option value="ALL">All workers in this rule</option></select></label>
        {c.scope === "CODES" && <label>Worker IDs, separated by commas<input required value={c.codes} onChange={e => changeC(i, { codes: e.target.value })} /></label>}
        <label>Rule source<input required value={c.source} onChange={e => changeC(i, { source: e.target.value })} /></label>
        <button type="button" className="outline" onClick={() => { setContributions(contributions.filter((_, n) => n !== i)); changed(); }}>Remove</button>
      </div>)}
      <button type="button" className="outline" disabled={contributions.length >= 2} onClick={() => {
        setContributions([...contributions, { scheme: contributions.some(c => c.scheme === "PF") ? "ESI" : "PF",
          basis: "BASE", employeeRate: "", employerRate: "", cap: "", rounding: "PAISE", scope: "CODES", codes: "", source: "" }]); changed();
      }}>Add contribution</button>
    </details>
  </>;
}
