# Shared chick reservations

The shared workflow requires the SQL migration and the matching web release. Previews
continue to use the browser-only trial: preview deployments share the production
authentication configuration and must not post test transactions. Trial entries are
never imported automatically.

## Posting model

- Sales View permits reading bookings. Farm View permits seeing bird batch availability.
  Sales Edit is required to reserve or close; Farm Edit is additionally required when
  closing an order that deducts farm birds.
- An open booking reduces available-to-promise, not physical inventory. Stock shortfalls
  are shown so staff can plan outsourcing. The database rechecks physical stock at pickup.
- Full pickup checks the saved version, locks the reservation and applicable bird record,
  creates one linked sale, deducts farm stock, and adds audit entries in one transaction.
  Retry uses the same reservation and returns the original sale ID.
- Procurement costs are posted as cost of goods sold using the existing ERP model.
  The acquired or produced inventory must already be entered at the proper cost.
  Other direct order expenses are included in the reservation margin, but are not
  posted automatically; enter the real expenses once in Accounting.
- Pickup records payment actually collected at pickup (Cash, M-Pesa, bank, or zero).
  Advance deposits, partial pickups, returns and adjustments to completed sales are
  not enabled by this release. An unpaid balance is shown, not marked as collected.

## Verification and release controls

Run the fixture against an isolated local PGlite database:
`npm install --no-save @electric-sql/pglite && node tests/reservations-transaction.cjs`.
The fixture uses synthetic users and inventory. Apply the migration only to the
explicitly approved Supabase project, then verify RPC grants and table/trigger metadata.
Publish the matching web revision and verify the production alias. Do not enter mock
bookings or post real sales merely to smoke-test production.
