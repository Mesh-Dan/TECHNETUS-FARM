begin;

-- Every supported ERP browser record write already uses SECURITY DEFINER RPCs:
-- apply_record_change or technestus_reservation_change, both of which keep audit rows.
-- Prevent authenticated REST clients from bypassing logging and version checks.
revoke insert, update, delete, truncate on table public.app_records from public, anon, authenticated;
grant select on table public.app_records to authenticated;

commit;
