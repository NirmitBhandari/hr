import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

export type WorkerPrivateDetails = { aadhaar: string; uan: string; esiNumber: string; bankName: string; bankAccount: string; ifsc: string; dateOfBirth: string };
type IdentityField = "aadhaar" | "uan" | "esiNumber";
export type WorkerPrivateFingerprints = Partial<Record<IdentityField, string>>;
export type MaskedWorkerPrivateDetails = Pick<WorkerPrivateDetails, "aadhaar" | "uan" | "esiNumber" | "bankName" | "bankAccount" | "ifsc" | "dateOfBirth">;
const fields: (keyof WorkerPrivateDetails)[] = ["aadhaar", "uan", "esiNumber", "bankName", "bankAccount", "ifsc", "dateOfBirth"];
const identityFields: IdentityField[] = ["aadhaar", "uan", "esiNumber"];
const blank = (): WorkerPrivateDetails => ({ aadhaar: "", uan: "", esiNumber: "", bankName: "", bankAccount: "", ifsc: "", dateOfBirth: "" });

function key() {
  const encoded = process.env.WORKER_PII_KEY ?? "";
  const value = Buffer.from(encoded, "base64");
  if (value.length !== 32) throw new Error("Private worker details are locked. Configure WORKER_PII_KEY as a base64 32-byte key first.");
  return value;
}
function fingerprint(field: keyof WorkerPrivateDetails, value: string, secret: Buffer) {
  return createHmac("sha256", secret).update(`worker-pii:${field}:${value}`).digest("hex");
}
function normalize(input: Partial<WorkerPrivateDetails>): WorkerPrivateDetails {
  const value = Object.fromEntries(fields.map(field => [field, String(input[field] ?? "").trim()])) as WorkerPrivateDetails;
  value.aadhaar = value.aadhaar.replace(/[\s-]/g, "");
  value.uan = value.uan.replace(/[\s-]/g, "");
  value.esiNumber = value.esiNumber.replace(/[\s-]/g, "").toUpperCase();
  value.bankAccount = value.bankAccount.replace(/\s/g, "");
  value.ifsc = value.ifsc.replace(/\s/g, "").toUpperCase();
  if (value.dateOfBirth) {
    const birthDate = new Date(`${value.dateOfBirth}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.dateOfBirth) || Number.isNaN(birthDate.getTime()) ||
        birthDate.toISOString().slice(0, 10) !== value.dateOfBirth) throw new Error("Enter a valid date of birth.");
  }
  if (value.aadhaar && !/^\d{12}$/.test(value.aadhaar)) throw new Error("Aadhaar must contain 12 digits.");
  if (value.uan && !/^\d{12}$/.test(value.uan)) throw new Error("UAN must contain 12 digits.");
  if (value.esiNumber && !/^[A-Z0-9]{5,30}$/.test(value.esiNumber)) throw new Error("Enter a valid ESI number.");
  if (value.bankAccount && !/^[A-Z0-9]{5,34}$/.test(value.bankAccount)) throw new Error("Enter a valid bank account number.");
  if (value.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(value.ifsc)) throw new Error("Enter a valid IFSC code.");
  if (value.bankName.length > 120) throw new Error("Bank name is too long.");
  return value;
}
function hasDetails(details: WorkerPrivateDetails) { return fields.some(field => details[field]); }
function mask(details: WorkerPrivateDetails): MaskedWorkerPrivateDetails {
  const show = (value: string, keep = 4) => value ? `${"•".repeat(Math.max(4, value.length - keep))}${value.slice(-keep)}` : "";
  return { aadhaar: show(details.aadhaar), uan: show(details.uan), esiNumber: show(details.esiNumber),
    bankName: details.bankName, bankAccount: show(details.bankAccount), ifsc: details.ifsc, dateOfBirth: show(details.dateOfBirth) };
}
function seal(details: WorkerPrivateDetails, secret: Buffer) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", secret, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(details), "utf8"), cipher.final()]);
  return `${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${encrypted.toString("base64")}`;
}
function open(ciphertext: string, secret: Buffer): WorkerPrivateDetails {
  const [ivText, tagText, dataText] = ciphertext.split(".");
  if (!ivText || !tagText || !dataText) throw new Error("Stored worker details cannot be opened. Check WORKER_PII_KEY.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(ivText, "base64"));
    decipher.setAuthTag(Buffer.from(tagText, "base64"));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(dataText, "base64")), decipher.final()]).toString("utf8");
    return normalize(JSON.parse(plaintext) as WorkerPrivateDetails);
  } catch { throw new Error("Stored worker details cannot be opened. Check that WORKER_PII_KEY has not changed."); }
}
export function mergeWorkerPrivateDetails(ciphertext: string | null, existingFingerprints: unknown,
  incoming: Partial<WorkerPrivateDetails>, existingMasked: unknown = null) {
  const hasIncoming = fields.some(field => String(incoming[field] ?? "").trim());
  if (!hasIncoming) return { ciphertext, fingerprints: (existingFingerprints as WorkerPrivateFingerprints | null) ?? null,
    masked: (existingMasked as MaskedWorkerPrivateDetails | null) ?? null };
  const secret = key(), prior = ciphertext ? open(ciphertext, secret) : blank(), supplied = normalize(incoming);
  const merged = { ...prior };
  for (const field of fields) if (String(incoming[field] ?? "").trim()) merged[field] = supplied[field];
  const fingerprints: WorkerPrivateFingerprints = {};
  for (const field of identityFields) if (merged[field]) fingerprints[field] = fingerprint(field, merged[field], secret);
  return { ciphertext: hasDetails(merged) ? seal(merged, secret) : null, fingerprints, masked: hasDetails(merged) ? mask(merged) : null };
}
