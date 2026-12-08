# Batch Budget vs Actual
Open **Batch Budget vs Actual** from the ERP menu or from Hatchery, Bird Stock,
Batch Sales & Profit, or Accounting. Select an individual hatch setting or
received supplier lot. Staff need Farm, Sales and Accounting View for the
combined report and Accounting Edit to save the plan. Budget numbers are
optional; an entered zero is not treated as a blank. The first-save timestamp
helps distinguish a budget recorded before work from a later planning entry.

For a hatch, compare eggs, hatch charges, Brooding and separate posted expenses
already linked to its batch. Confirmed hatch costs use the locked hatch basis;
Brooding uses cumulative feed, medication and other charges on linked Brooding
lots. Incomplete Brooding costs may show as partial. A supplier lot uses its
whole landed purchase cost, plus separate expenses linked to the lot. The
comparison does not add carried Bird Stock costs, sale COGS, or direct selling
expenses, and does not post anything to the ledger. Do not link extra expenses
that are already in the hatch, feed or purchase costs. A missing actual is not
zero. Variance is actual minus budget and uses only lines with both values.
Positive variance is unfavorable. Concurrent edits do not silently overwrite a
newer budget. A real budget is not pre-filled during release.

Apply `20261208231000_batch_budgets.sql` only after approval and before publishing
the matching UI. It adds a separate RLS-protected budget table and two
staff-only RPCs. `/batch-budget-preview.html` uses fictional browser-only
fixtures. For local verification, use `npm run build` then
`node tests/batch-budgets.cjs` with jsdom and @electric-sql/pglite on NODE_PATH.
