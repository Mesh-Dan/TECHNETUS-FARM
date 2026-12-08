# Audit Trail

The Administrator/Super Admin screen reads the existing audit log, whose row-level
security already limits access to active administrator accounts. The screen cannot
edit audit entries and fetches before/after snapshots only when requested. Date
filters and display use Kenya time. The log covers changes that were actually recorded;
it cannot recover old browser-only records or unlogged writes.

The optional production migration for this release removes direct browser API writes
to farm records so normal application changes pass through the existing versioned,
audited functions. The application has no direct INSERT, UPDATE, or DELETE calls for
app_records. This can affect separate custom REST clients that use direct writes;
they must switch to the supported RPC. Service-role backend rights are unchanged.
No historical data is changed by this migration.
