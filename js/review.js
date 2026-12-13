// Proof Before Pay — deterministic three-way match. Pure module, no DOM.
// Amounts are integer cents. The LLM never calculates; these rules do.

export const SNAPSHOTS = {
  "snapshot-1": {
    version: "snapshot-1",
    receipts: [
      { receipt_id: "R-01", receipt_line: 1, vendor_id: "V-DEMO", po_id: "PO-1001", po_line: 1, received_qty: 8, status: "POSTED", posted_at: "2026-12-01" },
    ],
  },
  "snapshot-2": {
    version: "snapshot-2",
    receipts: [
      { receipt_id: "R-01", receipt_line: 1, vendor_id: "V-DEMO", po_id: "PO-1001", po_line: 1, received_qty: 8, status: "POSTED", posted_at: "2026-12-01" },
      { receipt_id: "R-02", receipt_line: 1, vendor_id: "V-DEMO", po_id: "PO-1001", po_line: 1, received_qty: 2, status: "POSTED", posted_at: "2026-12-05" },
    ],
  },
};

export const PURCHASE_ORDERS = [
  { vendor_id: "V-DEMO", po_id: "PO-1001", po_line: 1, sku: "ITEM-A", ordered_qty: 10, unit_price_cents: 2000, currency: "USD" },
];

export const INVOICES = [
  { ingest_row_id: "A", vendor_id: "V-DEMO", invoice_no: "INV-01", invoice_line: 1, po_id: "PO-1001", po_line: 1, qty: 10, unit_price_cents: 2000, line_total_cents: 20000, currency: "USD" },
  { ingest_row_id: "B", vendor_id: "V-DEMO", invoice_no: "INV-01", invoice_line: 1, po_id: "PO-1001", po_line: 1, qty: 10, unit_price_cents: 2000, line_total_cents: 20000, currency: "USD" },
  { ingest_row_id: "C", vendor_id: "V-DEMO", invoice_no: "INV-02", invoice_line: 1, po_id: "PO-9999", po_line: 1, qty: 3, unit_price_cents: 2000, line_total_cents: 6000, currency: "USD" },
];

const normInvoiceNo = (s) => String(s).trim().toUpperCase();
const invKey = (r) => `${r.vendor_id}|${normInvoiceNo(r.invoice_no)}|${r.invoice_line}`;
const poKey = (r) => `${r.vendor_id}|${r.po_id}|${r.po_line}`;
const sameInvoice = (a, b) =>
  a.po_id === b.po_id && a.po_line === b.po_line && a.qty === b.qty &&
  a.unit_price_cents === b.unit_price_cents && a.line_total_cents === b.line_total_cents &&
  a.currency === b.currency;

/**
 * Review invoices against POs and a receipts snapshot.
 * options.evidenceAvailable=false models receiving-site refusal/offline:
 * amounts never increase, result is marked stale/EVIDENCE_UNAVAILABLE.
 */
export function reviewInvoices({ purchaseOrders = PURCHASE_ORDERS, invoices = INVOICES, receipts = [], snapshotVersion = "snapshot-1", evidenceAvailable = true } = {}) {
  const pos = new Map(purchaseOrders.map((p) => [poKey(p), p]));
  const findings = [];

  // Duplicate / conflict detection on invoice key.
  const groups = new Map();
  for (const inv of invoices) {
    const k = invKey(inv);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(inv);
  }
  const blockedKeys = new Set();
  const duplicateRows = new Set();
  for (const [k, rows] of groups) {
    if (rows.length > 1) {
      if (rows.every((r) => sameInvoice(r, rows[0]))) {
        rows.slice(1).forEach((r) => duplicateRows.add(r.ingest_row_id));
      } else {
        blockedKeys.add(k);
      }
    }
  }

  // Verified received qty per PO line (POSTED only, dedupe receipt key, cap at ordered).
  const receiptByKey = new Map();
  let receiptConflict = false;
  for (const r of receipts) {
    if (r.status !== "POSTED") continue;
    const k = `${r.receipt_id}|${r.receipt_line}`;
    if (receiptByKey.has(k)) {
      const prev = receiptByKey.get(k);
      if (prev.received_qty !== r.received_qty || prev.po_id !== r.po_id) receiptConflict = true;
      continue;
    }
    receiptByKey.set(k, r);
  }
  const receivedByPo = new Map();
  const receiptIdsByPo = new Map();
  for (const r of receiptByKey.values()) {
    const k = poKey(r);
    receivedByPo.set(k, (receivedByPo.get(k) || 0) + r.received_qty);
    if (!receiptIdsByPo.has(k)) receiptIdsByPo.set(k, []);
    receiptIdsByPo.get(k).push(r.receipt_id);
  }

  // Multiple distinct invoices on same PO line -> manual review (no double count).
  const poInvoiceCount = new Map();
  for (const inv of invoices) {
    if (duplicateRows.has(inv.ingest_row_id)) continue;
    const k = poKey(inv);
    poInvoiceCount.set(k, (poInvoiceCount.get(k) || 0) + 1);
  }

  for (const inv of invoices) {
    const base = { row: inv.ingest_row_id, invoice_no: normInvoiceNo(inv.invoice_no), po_id: inv.po_id, snapshot: snapshotVersion };
    if (duplicateRows.has(inv.ingest_row_id)) {
      findings.push({ ...base, status: "DUPLICATE", eligible_cents: 0, pending_cents: 0, blocked_cents: 0, reason: "Exact resend of an invoice already counted; contributes $0." });
      continue;
    }
    if (blockedKeys.has(invKey(inv))) {
      findings.push({ ...base, status: "CONFLICT", eligible_cents: 0, pending_cents: 0, blocked_cents: inv.line_total_cents, reason: "Same invoice key with different amount/qty/PO; whole group blocked for manual review." });
      continue;
    }
    if (!Number.isInteger(inv.qty) || inv.qty < 0 || inv.qty * inv.unit_price_cents !== inv.line_total_cents) {
      findings.push({ ...base, status: "INVALID", eligible_cents: 0, pending_cents: 0, blocked_cents: inv.line_total_cents, reason: "Invoice line arithmetic or quantity invalid." });
      continue;
    }
    const po = pos.get(poKey(inv));
    if (!po) {
      findings.push({ ...base, status: "MISSING_PO", eligible_cents: 0, pending_cents: 0, blocked_cents: inv.line_total_cents, reason: `Purchase order ${inv.po_id} not found; blocked separately.` });
      continue;
    }
    if (inv.currency !== po.currency || inv.unit_price_cents !== po.unit_price_cents) {
      findings.push({ ...base, status: "CONFLICT", eligible_cents: 0, pending_cents: 0, blocked_cents: inv.line_total_cents, reason: "Currency or unit price differs from PO; no conversion or correction applied." });
      continue;
    }
    if (!evidenceAvailable) {
      findings.push({ ...base, status: "EVIDENCE_UNAVAILABLE", eligible_cents: 0, pending_cents: inv.line_total_cents, blocked_cents: 0, stale: true, reason: "Receiving evidence unavailable (refused/offline/unverifiable); amount not raised, previous result is stale." });
      continue;
    }
    if (receiptConflict) {
      findings.push({ ...base, status: "CONFLICT", eligible_cents: 0, pending_cents: 0, blocked_cents: inv.line_total_cents, reason: "Conflicting receipt rows under same key; blocked." });
      continue;
    }
    if ((poInvoiceCount.get(poKey(inv)) || 0) > 1) {
      findings.push({ ...base, status: "MANUAL_REVIEW", eligible_cents: 0, pending_cents: inv.line_total_cents, blocked_cents: 0, reason: "Multiple distinct invoices on same PO line; manual review to avoid double counting." });
      continue;
    }
    const received = Math.min(receivedByPo.get(poKey(inv)) || 0, po.ordered_qty);
    const verifiedQty = Math.min(po.ordered_qty, received, inv.qty);
    const eligible = verifiedQty * po.unit_price_cents;
    findings.push({
      ...base,
      status: eligible === inv.line_total_cents ? "ELIGIBLE" : "PARTIAL",
      eligible_cents: eligible,
      pending_cents: inv.line_total_cents - eligible,
      blocked_cents: 0,
      evidence: { po_id: po.po_id, receipts: receiptIdsByPo.get(poKey(inv)) || [], invoice_no: normInvoiceNo(inv.invoice_no), received_qty: received, ordered_qty: po.ordered_qty },
      reason: `${received} of ${po.ordered_qty} units documented; $${(eligible / 100).toFixed(2)} eligible for manual review.`,
    });
  }

  const totals = findings.reduce((t, f) => ({
    eligible_cents: t.eligible_cents + f.eligible_cents,
    pending_cents: t.pending_cents + f.pending_cents,
    blocked_cents: t.blocked_cents + f.blocked_cents,
  }), { eligible_cents: 0, pending_cents: 0, blocked_cents: 0 });

  return { snapshot: snapshotVersion, evidence_available: evidenceAvailable, findings, totals, note: "Eligible for manual review only. Nothing is approved or paid." };
}

// Evidence gate: snapshot-2 amounts may only be calculated when the
// Receiving Dock partner actually verified R-02 in this run. Declined /
// unavailable / unverified requests fall back to the last verified
// snapshot-1 result, marked stale — never a local snapshot-2 raise.
export function resolveSnapshot(snapshotVersion = "snapshot-1", evidence = {}) {
  const verified = evidence.status === "verified" &&
    Array.isArray(evidence.receipt_ids) && evidence.receipt_ids.includes("R-02");
  if (snapshotVersion === "snapshot-2" && !verified) {
    return { snap: SNAPSHOTS["snapshot-1"], gated: true, evidence_status: evidence.status || "unverified" };
  }
  return { snap: SNAPSHOTS[snapshotVersion] || SNAPSHOTS["snapshot-1"], gated: false, evidence_status: evidence.status || "verified" };
}

export function checkInvoice(invoiceNo, snapshotVersion = "snapshot-1", evidence = {}) {
  const { snap, gated, evidence_status } = resolveSnapshot(snapshotVersion, evidence);
  const result = reviewInvoices({ receipts: snap.receipts, snapshotVersion: snap.version });
  let rows = result.findings.filter((f) => f.invoice_no === normInvoiceNo(invoiceNo));
  if (gated) rows = rows.map((f) => ({ ...f, stale: true, evidence_status }));
  return {
    ok: rows.length > 0, invoice_no: normInvoiceNo(invoiceNo),
    snapshot: snap.version, requested_snapshot: snapshotVersion,
    evidence_status, stale: gated, do_not_raise: gated,
    ...(gated ? { note: "Partner evidence declined/unavailable/unverified: showing last verified snapshot-1 amounts, marked stale. Do not raise." } : {}),
    findings: rows, totals: result.totals,
  };
}
