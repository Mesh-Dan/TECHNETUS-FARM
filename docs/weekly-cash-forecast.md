# Weekly cash forecast
Use **Weekly Cash Forecast** or the shortcut under **Accounting**. Staff with
Accounting View can read the plan; Accounting Edit is required to change it.
Existing farm, supplier, egg, invoice, reservation and accounting records are not changed.

1. Enter counted cash plus cleared M-Pesa and bank balances available before the
   first scheduled payment on the start date. Start the plan on any date and see
   eight seven-day windows. Update opening balances when rolling the dates forward.
2. Plan each farm's egg purchase with its payment date, quantity, unit price and
   optional delivery. Repeat weekly when terms are the same; edit individual weeks
   when prices, farm or quantity change. Do not enter shared transport twice.
3. Add dated expected customer receipts, feed, electricity, wages, repayments and
   other payments. If you have Sales access, unique invoice balances are available
   as references. Existing receipts are accounted for in the displayed balance; no
   open invoice or booking is counted automatically. Review receipt dates and
   amounts, and exclude entries that already cleared and are reflected in cash.
4. Review the first date cash falls short and the biggest gap, not just net cash at
   week-end. Expenses come before same-day receipts in the risk check. Save the
   shared forecast to see it across devices. If two people change the same plan,
   the second save cannot overwrite the first without reloading.

This is a cash planning view, not profit, a bank statement, or a purchase/payment
approval. The first plan starts blank; no balances or purchases are presumed.

## Release
Apply `20261208190000_weekly_cash_forecast.sql` before publishing the production
build. No plan exists until an authorized user saves one. The preview at
`/weekly-cash-preview.html` is isolated from Supabase and uses fictional fixtures.
