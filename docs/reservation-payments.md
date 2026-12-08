# Deposits and balance payments for shared reservations

- Record a deposit only after the money clears. The ERP records cash or bank/M-Pesa
  against Customer Deposits Held. It doesn't book a sale before pickup.
- Confirm full pickup and enter only any new payment received at that time. The
  existing deposit is applied to the receivable once; the sale amount is not reduced
  by the deposit, and the cash is not posted a second time.
- After pickup, later receipts reduce the remaining receivable. They do not create
  another sale or change its margin. The sale summary shows the updated amount paid.
- If the customer cancels before pickup, record an actual refund first, then cancel.
  This screen records money movements only; it never sends or requests money.
- Cash, bank and M-Pesa entries require a reference. An electronic reference may
  only be used once; a single transfer split over several bookings is not yet
  supported. The same request is safe to retry. Do not duplicate these entries as
  manual receipts or journals.
- Existing browser-only trial entries are never imported. Old posted pickup amounts
  are retained and treated as pickup-only payments if a later receipt is recorded.
- This release does not support post-pickup returns, split tender, or bad-debt write-offs.
  These are operational accounting tools, not a certification of IFRS compliance.

## Verification and release

Run the isolated PostgreSQL fixture with
`npm install --no-save @electric-sql/pglite && node tests/reservation-payments.cjs`.
The matching browser release only enables payment actions when the backend explicitly
advertises support. Apply the migration and publish the browser update only after
approval. Verify the live grants and production alias without entering test money.
