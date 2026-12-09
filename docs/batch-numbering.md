# Automatic batch numbering

The ERP assigns and stores a number when a new Egg Batch, Hatchery setting, Brooding batch, Bird Stock batch or outsourced batch is saved. It uses a shared database sequence for each section. Default prefixes: TCEG, TCHT, TCBR, TCBS and TCOS. The number uses at least three digits; after 999 the next is 1000. The ERP advances past numbers already used in older records. Labels remain assigned if the record is deleted.

The Super Admin can open **Team & Settings → Data & settings → Batch numbering** and change the prefix or advance the next number. Prefixes are reserved per section, not reassigned across sections. Changing a prefix does not rename old labels or lower the next number. Supplier invoice and batch references are recorded separately.

When setting eggs, select the existing Egg Batch. The Hatchery setting receives a separate code, while its source Egg Batch remains linked. Moving chicks creates a numbered destination batch and keeps its links to the original hatch and movement. Mortality uses the existing batch number, including outsourced lots for users with Farm and Sales view access. QR labels, sales reports and stock workflows continue using the underlying record IDs; a numbering change does not change inventory, prices, or ledger entries.

Existing records are left unchanged; an older supplier lot without an ERP batch code can still be selected by its supplier reference. Offline devices do not reserve numbers. If a save is confirmed but the number has not loaded, refresh before adding the same batch again.
