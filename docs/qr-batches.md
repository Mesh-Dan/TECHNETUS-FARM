# QR batch labels

In Hatchery, Brooding or Bird Stock, open QR batch labels and select the record.
The label includes the batch, breed, section, actual hatch date when recorded, and
reference. Print it from the live ERP for its permanent URL. The QR contains only
the ERP URL, the section and the record ID. It provides no session, passwords,
customer details or price data. Scanning opens the exact record after ERP sign-in
and permissions checks.

In Bird Stock, staff who can also view Sales may open only the pending pickups
linked to the selected stock record. Fully outsourced orders, other stock lots and
closed pickups are excluded. The existing pickup workflow and staff permissions
remain unchanged. No backend migration is required.

The packaged QR encoder is qrcode-generator 2.0.4 (MIT), from Kazuhiko Arase's
qrcode-generator project. See public/vendor/qr-generator.LICENSE.
To verify decoding locally: `npm install --no-save jsqr && node tests/qr-labels.cjs`.
