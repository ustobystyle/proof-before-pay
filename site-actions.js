// Read-only actions for the agent runtime. Names become website_<name> tools.
import { reviewInvoices, checkInvoice, SNAPSHOTS, PURCHASE_ORDERS, INVOICES } from "./js/review.js";

export class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_review_state",
      description: "Read the synthetic dataset summary: purchase orders, invoices, available receipt snapshots, and current totals. Read-only.",
      effect: "read",
      inputSchema: { type: "object", properties: { snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] } }, additionalProperties: false },
      execute: (args = {}) => {
        const snap = SNAPSHOTS[args.snapshot] || SNAPSHOTS["snapshot-1"];
        return { purchase_orders: PURCHASE_ORDERS, invoices: INVOICES, snapshots: Object.keys(SNAPSHOTS), current: reviewInvoices({ receipts: snap.receipts, snapshotVersion: snap.version }) };
      },
    });
    actions.register({
      name: "check_invoice",
      description: "Check one invoice (e.g. INV-01) against PO and receipt evidence. Returns eligible/pending/blocked cents with source rows. Read-only; deterministic rules calculate amounts.",
      effect: "read",
      inputSchema: { type: "object", required: ["invoice_no"], properties: { invoice_no: { type: "string" }, snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] } }, additionalProperties: false },
      execute: (args) => checkInvoice(args.invoice_no, args.snapshot || "snapshot-1"),
    });
    actions.register({
      name: "list_exceptions",
      description: "List duplicate, missing-PO and conflict exceptions with reasons. Read-only.",
      effect: "read",
      inputSchema: { type: "object", properties: { snapshot: { type: "string", enum: ["snapshot-1", "snapshot-2"] } }, additionalProperties: false },
      execute: (args = {}) => {
        const snap = SNAPSHOTS[args.snapshot] || SNAPSHOTS["snapshot-1"];
        const r = reviewInvoices({ receipts: snap.receipts, snapshotVersion: snap.version });
        return { snapshot: snap.version, exceptions: r.findings.filter((f) => ["DUPLICATE", "MISSING_PO", "CONFLICT", "INVALID"].includes(f.status)), totals: r.totals };
      },
    });
  }
}
export default SiteActions;
export function registerActions(actions) { return SiteActions.registerActions(actions); }
