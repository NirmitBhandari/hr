import { useState } from "react";

type WorkerRow = { wageCategory?: string | null }
type Props = { workers: WorkerRow[]; api: (path: string, body?: unknown) => Promise<any>; onSaved: () => Promise<unknown> };
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function WorkerOnboarding({ workers, api, onSaved }: Props) {
  const [kind, setKind] = useState<"PERMANENT" | "TEMPORARY">("PERMANENT");
  const [wageCategoryChoice, setWageCategoryChoice] = useState("");
  const [aadhaarAvailable, setAadhaarAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; setBusy(true); setError(""); setMessage("");
    const fields = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    fields.employmentType = kind;
    if (kind === "PERMANENT") {
      if (fields.wageCategory === "__OTHER__") fields.wageCategory = fields.customWageCategory?.trim() ?? "";
      delete fields.customWageCategory;
      const monthly = Number(fields.monthlySalary || 0), daily = Number(fields.dailyWage || 0);
      if (monthly > 0 && daily > 0) { setError("Enter either monthly salary or daily wage, not both."); setBusy(false); return; }
      if (monthly <= 0 && daily <= 0) { setError("Enter a monthly salary or daily wage to save this employee."); setBusy(false); return; }
      fields.rateBasis = monthly > 0 ? "MONTHLY" : "DAILY";
      fields.rate = String(monthly > 0 ? monthly : daily);
    } else {
      fields.rateBasis = "DAILY";
      fields.rate = fields.dailyWage || "0";
    }
    delete fields.monthlySalary; delete fields.dailyWage;
    if (kind === "TEMPORARY" && !fields.code?.trim()) fields.code = `W-${Date.now()}`;
    try {
      await api("/api/workers", fields);
      await onSaved();
      setMessage("Worker saved.");
      form.reset(); setAadhaarAvailable(false); setWageCategoryChoice("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return <div className="onboarding-page">
    <section className="card onboarding-card">
      <div className="onboarding-title"><h2>Add Employee (Permanent / Temporary)</h2></div>
      <div className="onboarding-tabs" role="tablist" aria-label="Employee type">
        <button type="button" role="tab" aria-selected={kind === "PERMANENT"} className={kind === "PERMANENT" ? "selected permanent" : "permanent"} onClick={() => { setKind("PERMANENT"); setError(""); }}>Permanent</button>
        <button type="button" role="tab" aria-selected={kind === "TEMPORARY"} className={kind === "TEMPORARY" ? "selected temporary" : "temporary"} onClick={() => { setKind("TEMPORARY"); setError(""); }}>Temporary</button>
      </div>
      <form key={kind} className={`onboarding-form ${kind.toLowerCase()}`} onSubmit={e => void save(e)}>
        {kind === "PERMANENT" ? <>
          <label>Date of Entry (Interview)<input name="entryDate" type="date" defaultValue={today()} required /></label>
          <label className="onboarding-aadhaar"><input type="checkbox" checked={aadhaarAvailable} onChange={e => setAadhaarAvailable(e.target.checked)} /><span>Aadhaar Card Available?</span></label>
          {aadhaarAvailable && <label>Aadhaar Number *<input name="aadhaar" inputMode="numeric" pattern="[0-9]{12}" maxLength={12} placeholder="Enter 12-digit Aadhaar" required /></label>}
          <label>Employee Code *<input name="code" required maxLength={50} /></label>
          <label>Full Name *<input name="name" required maxLength={150} /></label>
          <label>Date of Birth (DOB)<input name="dateOfBirth" type="date" /></label>
          <label>Date of Joining (DOJ)<input name="startsOn" type="date" defaultValue={today()} required /></label>
          <label>UAN (PF)<input name="uan" maxLength={16} placeholder="Enter UAN number" /></label>
          <label>ESI Number<input name="esiNumber" maxLength={30} placeholder="Enter ESI number" /></label>
          <label>Father / Husband Name<input name="fatherName" maxLength={150} /></label>
          <label>Gender<select name="gender" defaultValue="Male"><option>Male</option><option>Female</option><option>Other</option></select></label>
          <label>Mobile<input name="mobile" type="tel" maxLength={30} /></label>
          <label>Wage Category<select name="wageCategory" required value={wageCategoryChoice} onChange={e => setWageCategoryChoice(e.target.value)}>
            <option value="" disabled>Select wage category</option>
            {Array.from(new Set(["High Level", "Supervisor", "Operators", "Medium Level", "Low Level",
              ...workers.map(w => w.wageCategory).filter((x): x is string => !!x)])).map(category => <option key={category} value={category}>{category}</option>)}
            <option value="__OTHER__">Other — enter a category</option>
          </select></label>
          {wageCategoryChoice === "__OTHER__" && <label>Custom Wage Category<input name="customWageCategory" maxLength={100} required placeholder="Enter company category" /></label>}
          <label>Monthly Salary (Opt)<input name="monthlySalary" type="number" min="0" step="0.01" defaultValue="0" /></label>
          <label>Daily Wage (Opt)<input name="dailyWage" type="number" min="0" step="0.01" defaultValue="0" /></label>
        </> : <>
          <input type="hidden" name="startsOn" value={today()} />
          <label>Type of employee *<select name="temporaryType"><option value="REUSABLE">Reusable</option><option value="ONE_DAY">One day</option></select></label>
          <label className="onboarding-aadhaar"><input type="checkbox" checked={aadhaarAvailable} onChange={e => setAadhaarAvailable(e.target.checked)} /><span>Aadhaar Card Available?</span></label>
          {aadhaarAvailable && <label>Aadhaar Number *<input name="aadhaar" inputMode="numeric" pattern="[0-9]{12}" maxLength={12} placeholder="Enter 12-digit Aadhaar" required /></label>}
          <label>Employee ID / Ref.<input name="code" maxLength={50} /></label>
          <label>Full Name *<input name="name" required maxLength={150} /></label>
          <label>Father / Husband Name<input name="fatherName" maxLength={150} /></label>
          <label>Gender<select name="gender" defaultValue="Male"><option>Male</option><option>Female</option><option>Other</option></select></label>
          <label>Mobile<input name="mobile" type="tel" maxLength={30} /></label>
          <label>Daily Wage (Optional)<input name="dailyWage" type="number" min="0" step="0.01" defaultValue="0" /></label>
          <label className="onboarding-wide">Remarks<input name="remarks" maxLength={1000} /></label>
        </>}
        {error && <p className="alert error">{error}</p>}{message && <p className="alert success">{message}</p>}
        <button className={`primary onboarding-save ${kind.toLowerCase()}`} disabled={busy}>{busy ? "Saving…" : kind === "PERMANENT" ? "Save Permanent Employee" : "Save Temporary Labour"}</button>
      </form>
    </section>
  </div>;
}
