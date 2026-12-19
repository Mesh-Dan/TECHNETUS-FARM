# Farm Alerts (preview integration)

Farm & Hatchery → **Farm Alerts**; dashboard shortcut after Today's Priorities.
Recommended integration:
- Add `./farm-alerts.css` to `index.html`.
- Load `./farm-alerts.js` and then `./farm-alerts-erp.js` after existing Layers/Feeding route installers and before `./folder-nav.js`. Add them to the bundle as regular public assets. Include `farm-alerts` in the Farm folder route list, labels and search words (e.g. `alerts laying targets low feed runout reorder`).
- Run `supabase/migrations/20261219095900_technestus_farm_alerts.sql` after the existing Layers and Feeding migrations on a test farm. No existing farm records are edited. Do not apply this migration to production without the user's release instruction.
- Test with `node --test tests/farm-alerts.cjs`. The DB fixture in `tests/farm-alerts-db.cjs` additionally uses PGlite; set `PGLITE_MODULE` to the package resolution if necessary.

Forecast: current stock divided by average recorded issues across the prior 14 completed Kenya calendar days. The runout alert uses a four-day window and is suppressed unless there are at least three distinct issue days and stock history dating back to the start of the window. Reorder levels are still checked with sparse issue history; zero recorded stock gets a clear alert. Users without view access to both issue sources (Bird Stock and Brooding) can see permitted stock quantities but no whole-farm issue totals. Expenses and prices never appear. This is a check on recorded issues, not actual consumption or a promise about future usage.

Laying: authorized staff can save up to 20 target steps per flock in the farm database. A step applies from its starting age until the next step; there are no default breed values. Latest laying-rate metrics are checked against the flock's age on the date of that log, using starting birds for its denominator. Missing hatch dates, stale logs and invalid rates don’t generate underperformance alerts. Closed groups are excluded. Concurrent edits cannot silently overwrite another saved target. Targets affect alerts only; there are no inventory, accounting or notification side effects.
