# Customer request → quotation → confirmed order

In **Sales → Shared reservations → Customer quotations**, create a private
request link within the ERP and list the products you actually offer on it.
For farm-sourced chicks, use the breed names already used in Bird Stock. Do not
include unconfirmed catalogue items or prices. Only share the generated link
with the intended customer. No emails, SMS or WhatsApp messages are sent.

The customer uses the same link throughout:
1. Choose one product, age (1–3 days, 1/2/3 weeks, about a month, or exact days),
   quantity and delivery/pickup preference. Their request appears in Sales.
2. Staff chooses a dated physical batch, confirms supplier quantity and internal
   cost for any shortage, and states the all-in per-chick price and pickup or
   delivery date. A farm allocation is held for up to 48 hours. Expired or
   withdrawn quotes release the hold automatically; Hatch-to-Orders includes it
   while active. A supplier confirmation is not marked stock on hand.
3. The buyer reviews the quote on the same link and confirms it. The server
   checks the same approved quote version and available stock again and creates
   exactly one Shared reservation. No sale, cash or stock deduction occurs.
   Farm pickup/delivery is fulfilled through the normal reservation workflow;
   verify costs and physical outsourced stock before fulfilment. Accepted price,
   date and quantity are not silently changed; offer a new quote if needed.
4. The link then shows its order and printable recorded payment acknowledgements.
   Buyers cannot see internal sourcing costs, other customers or payment references.

The isolated demo simulates staff quotation and customer confirmation. No
customer records are accessed. For live, publish the separate customer shell,
apply both `20261208200000_customer_portal.sql` and
`20261208210000_customer_quotations.sql`, and configure the staff ERP origin file
with the verified customer host. Do not reduce staff ERP access protection.
