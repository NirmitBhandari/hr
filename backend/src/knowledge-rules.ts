import { workspace } from "./workspace.js";
import { db } from "./dashboard.js";
import { addDocument, approveDocument } from "./rag.js";
import { listRules } from "./company-pay-rules.js";

export async function indexReviewedRules(actor: string) {
  const rules = await listRules();
  let indexed = 0;
  for (const [i, rule] of rules.entries()) {
    const source = "pay-rule:" + rule.id;
    const newer = i > 0 ? new Date(rules[i - 1].startsOn.getTime() - 86400000).toISOString().slice(0, 10) : "";
    const existing = await db.knowledgeDocument.findUnique({ where: { companyId_source: { companyId: workspace().companyId, source } } });
    if (existing) {
      await db.knowledgeDocument.update({ where: { id: existing.id }, data: { effectiveTo: newer ? new Date(newer) : null } });
      continue;
    }
    const settings = rule.settings as { grossFormula: string; netFormula: string };
    const from = rule.startsOn.toISOString().slice(0, 10);
    const doc = await addDocument({ title: "Reviewed hourly rule " + from, source,
      effectiveFrom: from, effectiveTo: newer,
      content: `Effective ${from}. Hourly preview rule. Gross: ${settings.grossFormula}. Net: ${settings.netFormula}. Review reason: ${rule.reason}` });
    await approveDocument(doc.id, true, actor); indexed++;
  }
  return { indexed };
}
