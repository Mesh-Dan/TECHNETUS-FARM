# Technestus customer portal

The guest page is branded Technestus and must be hosted as a standalone public
**shell**, on a different origin from the protected ERP. It has no list of
orders or accounts. Real order, pickup and payment fields appear only when a
customer holds an active private link. Staff manually copy and privately share
it with the intended customer. The ERP does not send a link or accept payments.

After activation, **Sales → Shared reservations → Customer link** lets staff
with Sales Edit issue, replace, or revoke the link for one open or collected
reservation. The secret is shown once. Links expire in 14 days by default
(configurable from 1 to 30). Replacing or revoking a link, or cancelling the
booking, stops the old link working. A bearer link can be forwarded: if it
reaches the wrong recipient, revoke it and issue a new one. A pickup note is
visible to the person holding the link. Mark Ready only after verifying the chicks.
If the booking changes, verify Ready again before telling the buyer to travel.

The customer can see quantity, order state and pickup, total, net deposit,
recorded receipts, and balance. A receipt can be printed or saved as PDF. It
is a payment acknowledgement, not a tax invoice. No contact details, staff or
sourcing information, third-party transaction codes, or other orders are exposed.

## Preview and activation

- Protected ERP preview route `/customer-portal-preview.html` uses a fictional
  order only; it never calls Supabase. No production link exists or is sent.
- On explicit approval, deploy only the output of
  `node tools/build-customer-portal.cjs /path/to/standalone-output` to its own
  Vercel project or equivalent static HTTPS origin, never the ERP files. Verify
  actually unauthenticated access to that shell; leave ERP protection unchanged.
- Apply `20261208200000_customer_portal.sql` to the approved Supabase project;
  confirm no direct public table reads, only token-scoped guest RPC, staff
  Sales Edit for management, and zero production tokens created by the rollout.
  Guest URLs carry the token in a fragment removed before showing or printing
  the order. Database stores a hash; guest RPC uses POST with no persistent storage.
- Set `public/customer-portal-origin.js` to the verified standalone public shell,
  increment the asset cache if the prior release requires it, and publish the
  tested build to the ERP. No sample bookings, payments or links on production.
