# Farm Operations preview

The existing Technestus farm stays on the single-farm deployment. This change adds three operational capabilities and a separate-customer setup workflow. The preview at `/farm-operations-preview.html` uses fictional records and never calls Supabase.

- **Layers:** create one daily entry with feed, collection, rejects, optional grades, other egg movements and losses. Each issue consumes actual feed stock and allocates its recorded weighted-average cost. Sale by egg or 30-egg tray reduces the chosen grade; full, partial or unpaid sales post to Accounting. Later collections clear the sale's receivable. Visual direct margin is an estimate only when cost is known; operating expenses and cost of sales are not re-posted. Historical records are kept. Order by date: daily production before sale, oldest unsynced day first.
- **Weak connectivity:** open a flock while signed in online. Daily entries saved locally are isolated to the current site, database and user; use a trusted phone, since drafts are stored in this browser. They retry when the Layers screen is active and the connection returns. After reopening or signing out, reconnect, sign in as the same user and open Layers. A conflict needs review; never re-enter a confirmed day just to clear it. Pending entries do not count as shared stock. Financial sales and receipts require an online connection; an uncertain save must be checked against history or retried with exactly the same details.
- **Farm Alerts:** use Farm & Hatchery → Farm Alerts or the dashboard shortcut. Enter the farm's own age targets for each flock. Estimated feed runout is not a supplier order or notification; verify physical stock.
- **Customer farms:** use a dedicated site and separate Supabase project per farm. No shared login, shared database, or cross-farm reporting. The packager does not create paid resources. Follow the isolation and verification guide before taking on a customer.

## Release checks

1. Verify main still points to the intended starting commit. Build and run the preview UI, queue unit tests, linked-layer ledger DB tests, alert tests and isolated workspace packaging tests. No sample data should be added to the live database.
2. On a dedicated staging Supabase project, apply canonical baseline migrations and then the two new migrations. Verify an authorized day and sale under separate test roles on a staging domain, then check Accounting, Farm Stock Summary and the same device after a temporary outage.
3. Only after approval release the two database migrations and matching app version together. The old daily writer permits legacy exact replay but will reject a new old-version form submission; inform staff to refresh online. Do not attempt rollback by deleting existing records.
