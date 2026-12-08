# Month-End Close

From Accounting → Month-End Close, the Super Admin can review the ERP cash and
combined Bank/M-Pesa balance for a finished month. Compare these with the cash
count and reconciled statements dated at that month-end. Enter live birds per
month-end records and the independently counted live birds, and cite the
supporting evidence. Today's stock figures are not used as a historical count.
Correct discrepancies and missing posting dates before closing.

Closing locks dated financial postings and chick movements on or before the
selected cutoff, including edits or deletion of existing entries. Future
postings remain open. Later payments on an older supplier bill or a completed
reservation can still post with their actual open-period dates without
rewriting the older transaction. Linking an invoice after closing cannot
change already closed postings. Draft reservations and unrelated operational
settings are not financial postings.

Only the Super Admin can reopen the latest closing event, with a recorded
reason. This rolls back to the previous cutoff, if any; it does not remove prior
history or modify transactions. Prefer a dated correction in an open period
unless an authorized reopening is necessary. Closing the ledger does not
certify compliance or file returns. The first release doesn't add separate
approval queues for refunds or price changes.

Local database test:
`npm install --no-save @electric-sql/pglite && node tests/month-end-close.cjs`.
The preview cannot close or reopen a live period. Applying the migration and
publishing the matching web version do not close any period.
