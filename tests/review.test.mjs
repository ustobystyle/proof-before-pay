import assert from "node:assert";
import { reviewInvoices, SNAPSHOTS, INVOICES } from "../js/review.js";

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log("ok -", name); };
const byRow = (r) => Object.fromEntries(r.findings.map((f) => [f.row, f]));

// 1. Partial delivery 8/10
check("partial 8/10: $160 eligible, $40 pending", () => {
  const r = reviewInvoices({ receipts: SNAPSHOTS["snapshot-1"].receipts, snapshotVersion: "snapshot-1" });
  const f = byRow(r);
  assert.equal(f.A.eligible_cents, 16000);
  assert.equal(f.A.pending_cents, 4000);
  assert.deepEqual(f.A.evidence.receipts, ["R-01"]);
});
// 2. Two more units, rerun
check("snapshot-2: $200 eligible, $0 pending, R-02 added", () => {
  const r = reviewInvoices({ receipts: SNAPSHOTS["snapshot-2"].receipts, snapshotVersion: "snapshot-2" });
  const f = byRow(r);
  assert.equal(f.A.eligible_cents, 20000);
  assert.equal(f.A.pending_cents, 0);
  assert.deepEqual(f.A.evidence.receipts, ["R-01", "R-02"]);
  assert.equal(r.findings.filter((x) => x.row === "A").length, 1);
});
// 3. Duplicate resend
check("duplicate B contributes $0, total not $400", () => {
  const r = reviewInvoices({ receipts: SNAPSHOTS["snapshot-2"].receipts, snapshotVersion: "snapshot-2" });
  assert.equal(byRow(r).B.status, "DUPLICATE");
  assert.equal(byRow(r).B.eligible_cents, 0);
  assert.equal(r.totals.eligible_cents, 20000);
});
// 4. Missing PO
check("C missing PO-9999: $60 blocked separately", () => {
  const r = reviewInvoices({ receipts: SNAPSHOTS["snapshot-1"].receipts });
  assert.equal(byRow(r).C.status, "MISSING_PO");
  assert.equal(byRow(r).C.blocked_cents, 6000);
  assert.equal(byRow(r).A.pending_cents, 4000);
});
// 5. Evidence unavailable
check("evidence unavailable: no raise, stale", () => {
  const r = reviewInvoices({ receipts: [], evidenceAvailable: false });
  assert.equal(byRow(r).A.status, "EVIDENCE_UNAVAILABLE");
  assert.equal(byRow(r).A.eligible_cents, 0);
  assert.equal(byRow(r).A.stale, true);
});
// 6. Same key different amount / currency
check("same key different amount blocks group", () => {
  const inv = INVOICES.map((r) => r.ingest_row_id === "B" ? { ...r, qty: 9, line_total_cents: 18000 } : r);
  const r = reviewInvoices({ invoices: inv, receipts: SNAPSHOTS["snapshot-1"].receipts });
  assert.equal(byRow(r).A.status, "CONFLICT");
  assert.equal(byRow(r).B.status, "CONFLICT");
});
check("currency mismatch blocked, no conversion", () => {
  const inv = INVOICES.map((r) => r.ingest_row_id === "A" ? { ...r, currency: "EUR" } : r).filter((r) => r.ingest_row_id !== "B");
  const r = reviewInvoices({ invoices: inv, receipts: SNAPSHOTS["snapshot-1"].receipts });
  assert.equal(byRow(r).A.status, "CONFLICT");
});
console.log(`All ${passed} tests passed.`);
