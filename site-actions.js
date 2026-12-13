// Read-only actions for the agent runtime. Names become website_<name> tools.
// Evidence gate: snapshot-2 is only calculated with partner-verified R-02;
// declined/unavailable falls back to last verified snapshot-1, stale.
import { reviewInvoices, checkInvoice, resolveSnapshot, SNAPSHOTS, PURCHASE_ORDERS, INVOICES } from "./js/review.js";

const evidenceProps = {
  evidence_status: { type: "string", enum: ["verified", "declined", "unavailable"], description: "verified only if the Receiving Dock partner replied in this run; declined/unavailable if the visitor refused or partner did not answer" },
  partner_receipt_ids: { type: "array", items: { type: "string" }, description: "Receipt IDs exactly as reported by the partner reply (e.g. [\"R-01\",\"R-02\"]). Required for snapshot-2." },
};
const evidenceOf = (args = {}) => ({ status: args.evidence_status, receipt_ids: args.partner_receipt_ids });

export class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_review_state",
      description: "Read the synthetic dataset summary and current totals. snapshot-2 requires evidence_status=verified and partner_receipt_ids including R-02 from the Receiving Dock reply; otherwise returns last verified snapshot-1 marked stale. Read-only.",
      effect: "read",
      inputSchema: { type: "object", properties: { snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] }, ...evidenceProps }, additionalProperties: false },
      execute: (args = {}) => {
        const { snap, gated, evidence_status } = resolveSnapshot(args.snapshot || "snapshot-1", evidenceOf(args));
        return { purchase_orders: PURCHASE_ORDERS, invoices: INVOICES, snapshots: Object.keys(SNAPSHOTS), snapshot: snap.version, evidence_status, stale: gated, do_not_raise: gated, current: reviewInvoices({ receipts: snap.receipts, snapshotVersion: snap.version }) };
      },
    });
    actions.register({
      name: "check_invoice",
      description: "Check one invoice (e.g. INV-01) against PO and receipt evidence. snapshot-2 requires evidence_status=verified and partner_receipt_ids including R-02 from the Receiving Dock reply; declined/unavailable returns last verified $160/$40 marked stale, never raised. Read-only; deterministic rules calculate amounts.",
      effect: "read",
      inputSchema: { type: "object", required: ["invoice_no"], properties: { invoice_no: { type: "string" }, snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] }, ...evidenceProps }, additionalProperties: false },
      execute: (args) => checkInvoice(args.invoice_no, args.snapshot || "snapshot-1", evidenceOf(args)),
    });
    actions.register({
      name: "list_exceptions",
      description: "List duplicate, missing-PO and conflict exceptions. snapshot-2 requires partner-verified R-02 evidence; otherwise last verified snapshot-1, stale. Read-only.",
      effect: "read",
      inputSchema: { type: "object", properties: { snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] }, ...evidenceProps }, additionalProperties: false },
      execute: (args = {}) => {
        const { snap, gated, evidence_status } = resolveSnapshot(args.snapshot || "snapshot-1", evidenceOf(args));
        const r = reviewInvoices({ receipts: snap.receipts, snapshotVersion: snap.version });
        return { snapshot: snap.version, evidence_status, stale: gated, do_not_raise: gated, exceptions: r.findings.filter((f) => ["DUPLICATE", "MISSING_PO", "CONFLICT", "INVALID"].includes(f.status)), totals: r.totals };
      },
    });
  }
}
export default SiteActions;
export function registerActions(actions) { return SiteActions.registerActions(actions); }
