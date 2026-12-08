# Hatch-to-Orders Planner
Open **Hatchery → Hatch-to-Orders Planner** (also available from Sales and the menu).
Active users need both Farm View and Sales View. The planner is read-only and uses
one Supabase snapshot of shared open reservations, Bird Stock, Brooding and Hatchery.

- The dated list subtracts shared bookings once. Open bookings hold their exact
  stock, even outside the selected window; undated bookings are held first.
- An outside allocation counts only when marked physically in hand. The books,
  bookings, stock and actual pickup process do not change.
- The age band for an existing booking comes from its assigned batch, not a
  separate customer preference. Enter an exact number of days in the planner to
  test a strict requirement without saving or changing the booking. Confirm breed
  and age before reassigning. Verifiable same-breed and matching-age alternatives
  alone contribute to possible coverage.
- Protect exact assignments first, then suggest remaining stock, eligible live
  Brooding counts and future hatches, in date order. Optional trial orders use what
  remains after the visible plan and are not saved. Future hatch estimates use
  floor(eggs set × editable assumed hatch rate ÷ 100), not actual saleable birds.
- Overdue hatches awaiting results, planned egg purchases, and completed settings
  not moved to Brooding/Bird Stock are not counted as supply. Linked stock movements
  avoid counting a hatch result again. Do not enter the same birds twice manually.
- Refresh before promising chicks; Brooding counts and future hatch estimates are
  not yet Bird Stock or guarantees. The planner assumes no further losses before
  pickup and no outside chicks beyond those marked in hand.

## Release
Apply `20261208193000_hatch_order_planner.sql` before publishing. The migration adds
one permission-checked read-only function and writes no data. The preview demo
routes only fictional records into the same planner UI.
