# Batch Sales & Profit
The section is available from the menu and from Egg Batches, Hatchery, Bird
Stock and Sales. Reporting uses Farm, Sales and Accounting View permissions.
It follows saved egg IDs through Hatchery, actual hatch date, Brooding and
individual Bird Stock lots, without guessing links for old records.

- **Farm sales:** Move live chicks from Hatchery to Bird Stock (directly or
  through Brooding). Complete pickups in Shared reservations as before, or use
  **Record direct farm sale** for a new walk-in. A direct sale posts once and
  deducts only unreserved stock; existing reservations and quote holds stay
  protected. The actual age uses the recorded hatch and sale dates, not a
  fixed age band. Do not record the same sale twice in the general Sales form.
- **Outsourced:** In Batch Sales & Profit, receive each actual supplier lot with
  its breed, actual hatch date, receipt reference, quantity and landed cost.
  For an order with outsourced chicks, choose **Link supplier lots to a
  reservation** and assign saved lots to the outside quantity. More than one
  supplier lot can fulfil the order. Until the quantities and cost match,
  completing that pickup is blocked; open/cancelled/closed reservations hold,
  release or consume the lot accordingly. Outside birds are not counted as farm
  production. For a direct outside sale, create a Shared reservation with
  outside quantity, attach actual lots, then complete pickup.
- **Costs and margins:** Historical unit price, revenue, age, carried cost
  and apportioned direct selling expense come from the recorded sale. Link
  extra expenses already entered in Accounting; the link does not pay or post
  them again. Do not attach a cost already carried in hatch, brooding, landed
  cost or direct selling expense. Linked additional expenses are assigned by
  chicks sold, with the unsold proportion left against the rest of the batch.
  Management margin after linked costs is shown separately from cash received
  and does not change posted COGS. Shared sale-level cash and direct selling
  costs are apportioned by chick count. This is direct margin, not net profit
  after all overheads.
- **Closeout:** A sold-out lot/report is marked final automatically when all
  birds reconcile to linked sales and no tracked birds remain. A split egg
  batch’s report is final only when eggs set match eggs received and all its
  linked hatch settings are final. Reports with missing links or quantities are
  flagged rather than guessed; older unlinked sales are not retroactively
  assigned. Use **Print / save report**.

Apply `20261208220000_batch_sale_trace.sql` only after approval and before the
matching production build. No historical rows or example orders are migrated.
The protected preview at `/batch-sales-preview.html` uses fictional records only.
