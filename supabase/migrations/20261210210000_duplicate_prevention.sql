-- Existing records are not rewritten. Confirm exact references, not similarity.
begin;
create schema if not exists technestus_duplicate_private;
revoke all on schema technestus_duplicate_private from public, anon, authenticated;
create function technestus_duplicate_private.key(v text) returns text
language sql immutable set search_path=pg_catalog
as $$select nullif(lower(btrim(regexp_replace(v,'[[:space:]]+',' ','g'))),'')$$;

create function technestus_duplicate_private.egg_guard() returns trigger
language plpgsql security definer set search_path=pg_catalog
as $$
declare k text; batches bigint; available bigint; q bigint; jp jsonb; keep_old boolean:=false;
begin
 if new.module not in ('eggs','hatches') then return new; end if;
 if tg_op='UPDATE' then keep_old:=not old.deleted and old.module=new.module; end if;
 if new.module='hatches' then
   if new.deleted then return new; end if;
   if keep_old and (old.payload->>'eggBatchId',old.payload->>'eggsSet',old.payload->>'setDate')
      is not distinct from (new.payload->>'eggBatchId',new.payload->>'eggsSet',new.payload->>'setDate') then return new; end if;
   k:=nullif(new.payload->>'eggBatchId','');
   if k is null then
     if keep_old and coalesce(old.payload->>'eggBatchId','')='' and
        (new.payload->>'eggsSet',new.payload->>'setDate') is not distinct from (old.payload->>'eggsSet',old.payload->>'setDate') then return new; end if;
     raise exception 'Duplicate check: Select the source egg batch before saving the setting.';
   end if;
   perform pg_advisory_xact_lock(hashtextextended('duplicate:eggs:'||k,0));
   select payload into jp from public.app_records where module='eggs' and record_id=k and not deleted;
   if jp is null then raise exception 'Duplicate check: The source egg batch is no longer available. Refresh and select it again.'; end if;
   if coalesce(new.payload->>'eggsSet','') !~ '^[1-9][0-9]{0,8}$' then
     raise exception 'Duplicate check: Enter a positive whole number of eggs.';
   end if;
   q:=(new.payload->>'eggsSet')::bigint;
   available:=case when jp->>'quantity' ~ '^[0-9]{1,9}$' then (jp->>'quantity')::bigint else 0 end;
   select coalesce(sum(case when r.payload->>'eggsSet' ~ '^[0-9]{1,9}$' then (r.payload->>'eggsSet')::bigint else 0 end),0)
   into batches from public.app_records r where r.module='hatches' and not r.deleted and r.record_id<>new.record_id and r.payload->>'eggBatchId'=k;
   if batches+q>available and not (keep_old and coalesce(old.payload->>'eggBatchId','')=k
       and old.payload->>'eggsSet' ~ '^[0-9]{1,9}$' and q<=(old.payload->>'eggsSet')::bigint) then
     raise exception 'Duplicate check: This setting would use more eggs than are left in the source batch. Refresh and check linked settings.';
   end if;
 else
   if not keep_old then return new; end if;
   if not new.deleted and old.payload->>'quantity' is not distinct from new.payload->>'quantity' then return new; end if;
   perform pg_advisory_xact_lock(hashtextextended('duplicate:eggs:'||new.record_id,0));
   select coalesce(sum(case when r.payload->>'eggsSet' ~ '^[0-9]{1,9}$' then (r.payload->>'eggsSet')::bigint else 0 end),0)
   into batches from public.app_records r where r.module='hatches' and not r.deleted and r.payload->>'eggBatchId'=new.record_id;
   if (new.deleted and exists(select 1 from public.app_records r where r.module='hatches' and not r.deleted and r.payload->>'eggBatchId'=new.record_id)) or
      (not new.deleted and batches>case when new.payload->>'quantity' ~ '^[0-9]{1,9}$' then (new.payload->>'quantity')::bigint else 0 end)
   then raise exception 'Duplicate check: This egg batch already has linked settings. Review them before reducing or removing the source.'; end if;
 end if;
 return new;
end $$;

-- Global lock is short-lived and serializes the check across posting paths.
-- Exclude linked journals (their owning events are checked) and nonposting receipts.
create function technestus_duplicate_private.payment_lock() returns void
language plpgsql set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('technestus_month_end_cutoff',0));
 perform pg_advisory_xact_lock(hashtextextended('technestus_duplicate_posting',0));
end $$;
create function technestus_duplicate_private.linked_sale(invoice_no text) returns boolean
language sql stable security definer set search_path=pg_catalog
as $$select exists(select 1 from public.app_records s where s.module='sales' and not s.deleted
  and technestus_duplicate_private.key(s.payload->>'invoice')=invoice_no)$$;
create function technestus_duplicate_private.record_ref(ref_norm text, caller text, own_id text) returns boolean
language sql stable security definer set search_path=pg_catalog
as $$
select exists (select 1 from public.app_records r where not r.deleted
 and (r.module,r.record_id) is distinct from (caller,own_id)
 and technestus_duplicate_private.key(r.payload->>'reference')=ref_norm
 and (r.module in ('expenses') or
      (r.module='journals' and not (r.payload ? 'reservationPaymentKind' or r.payload ? 'assetTargetEvent')) or
      (r.module='receipts' and technestus_duplicate_private.key(r.payload->>'invoice') is not null
       and not technestus_duplicate_private.linked_sale(technestus_duplicate_private.key(r.payload->>'invoice'))
       and exists (select 1 from public.app_records i where i.module='invoices' and not i.deleted
                   and technestus_duplicate_private.key(i.payload->>'number')=technestus_duplicate_private.key(r.payload->>'invoice')))))
$$;
create function technestus_duplicate_private.payment_seen(ref_norm text, caller text) returns boolean
language sql stable security definer set search_path=pg_catalog
as $$
select (caller<>'reservation' and exists(select 1 from public.technestus_reservation_payments t
         where t.method in ('mpesa','bank') and technestus_duplicate_private.key(t.reference)=ref_norm))
    or (caller<>'asset' and exists(select 1 from technestus_assets_private.events t where t.kind='payment'
         and t.method in ('mpesa','bank') and technestus_duplicate_private.key(t.reference)=ref_norm))
    or (caller in ('service','reservation','asset') and exists(select 1 from technestus_services_private.payments t
         where technestus_duplicate_private.key(t.reference)=ref_norm))
$$;
create function technestus_duplicate_private.source_payment() returns trigger
language plpgsql security definer set search_path=pg_catalog
as $$
declare k text; caller text;
begin
 if tg_table_schema='public' then
  if new.method not in ('mpesa','bank') then return new; end if;
  caller:='reservation';
 elsif tg_table_schema='technestus_assets_private' then
  if new.kind<>'payment' or new.method is null or new.method not in ('mpesa','bank') then return new; end if;
  caller:='asset';
 else caller:='service';
 end if;
 k:=technestus_duplicate_private.key(new.reference);
 if k is null then return new; end if;
 perform technestus_duplicate_private.payment_lock();
 if technestus_duplicate_private.payment_seen(k,caller)
 or (caller='asset' and exists(select 1 from technestus_assets_private.events t where t.kind='payment'
       and t.method in ('mpesa','bank') and technestus_duplicate_private.key(t.reference)=k))
 or (caller='reservation' and exists(select 1 from public.technestus_reservation_payments t where t.method in ('mpesa','bank')
       and technestus_duplicate_private.key(t.reference)=k))
 or (caller<>'service' and technestus_duplicate_private.record_ref(k,'','')) then
   raise exception 'Duplicate check: That payment reference is already recorded. Open the existing transaction instead.';
 end if;
 -- Service receipts don't post to the ledger. A separate authorized accounting
 -- entry is permitted for them, but not a second service payment.
 return new;
end $$;

create function technestus_duplicate_private.record_guard() returns trigger
language plpgsql security definer set search_path=pg_catalog
as $$
declare m text:=new.module; p jsonb:=new.payload; prev jsonb:='{}'::jsonb;
 k text; key2 text; fld text; old_k text; invoice_no text; invoice_case text; posting boolean:=false;
 refnorm text; before_ref text; previous_invoice text;
begin
 if tg_op='UPDATE' and not old.deleted and old.module=m then prev:=old.payload; end if;
 if m in ('birds','brooding') then
   if new.deleted or p ? 'chainMovementId' then return new; end if;
   k:=technestus_duplicate_private.key(p->>'intakeReference');
   old_k:=technestus_duplicate_private.key(prev->>'intakeReference');
   if prev='{}'::jsonb and k is null then
     raise exception 'Duplicate check: Enter a real intake reference for new birds, or use Move chicks on an existing batch.';
   end if;
   if old_k is not null and k is null then
     raise exception 'Duplicate check: Keep the intake reference so this batch cannot be entered twice.';
   end if;
   if k is not null and k is distinct from old_k then
     perform pg_advisory_xact_lock(hashtextextended('technestus_duplicate_intake:'||k,0));
     if exists(select 1 from public.app_records r where r.module in ('birds','brooding') and not r.deleted
       and (r.module,r.record_id)<>(m,new.record_id) and technestus_duplicate_private.key(r.payload->>'intakeReference')=k) then
       raise exception 'Duplicate check: That intake reference already exists in Brooding or Bird Stock. Open the original batch.';
     end if;
   end if;
   return new;
 end if;
 if m not in ('sales','invoices','receipts','journals','expenses','payables','investors','investments','repayments') then return new; end if;
 if m='journals' and (p ? 'reservationPaymentKind' or p ? 'assetTargetEvent') then return new; end if;
 if new.deleted then
   if m='invoices' then
     perform technestus_duplicate_private.payment_lock();
     k:=technestus_duplicate_private.key(prev->>'number');
     if k is not null and exists (select 1 from public.app_records r where r.module in ('sales','receipts') and not r.deleted and technestus_duplicate_private.key(r.payload->>'invoice')=k) then
       raise exception 'Duplicate check: This invoice is linked to a sale or receipt. Review that link before removing it.';
     end if;
   end if;
   return new;
 end if;
 -- Legacy rows can still be edited when their old reference is left unchanged.
 if m='sales' then fld:='saleReference';
 elsif m in ('invoices','receipts') then fld:='number';
 elsif m='payables' then fld:='billId';
 elsif m='investors' then fld:='investorId';
 elsif m='investments' then fld:='agreementId';
 elsif m='repayments' then fld:='paymentId';
 end if;
 if fld is not null then
   k:=technestus_duplicate_private.key(p->>fld);
   old_k:=technestus_duplicate_private.key(prev->>fld);
   key2:=case when m='payables' then technestus_duplicate_private.key(p->>'supplier') end;
   if k is not null and (k is distinct from old_k or (m='payables' and key2 is distinct from technestus_duplicate_private.key(prev->>'supplier'))) then
     perform technestus_duplicate_private.payment_lock();
     if m='sales' and exists(select 1 from public.technestus_reservations b where b.stage in ('open','closed')
          and k in (b.id::text,'res-'||b.id::text,'reservation-'||b.id::text)) then
       raise exception 'Duplicate check: This is a reservation reference. Open the original reservation to record or view the sale.';
     end if;
     if exists(select 1 from public.app_records r where r.module=m and r.record_id<>new.record_id and not r.deleted and
          technestus_duplicate_private.key(r.payload->>fld)=k
          and (m<>'payables' or technestus_duplicate_private.key(r.payload->>'supplier') is not distinct from key2)) then
       raise exception 'Duplicate check: That reference is already assigned in this section. Open the existing record.';
     end if;
   end if;
 end if;
 if m in ('sales','receipts') then
   invoice_no:=technestus_duplicate_private.key(p->>'invoice');
   previous_invoice:=technestus_duplicate_private.key(prev->>'invoice');
   if invoice_no is not null and (invoice_no is distinct from previous_invoice or (p->>'invoice') is distinct from (prev->>'invoice') or
      (m='sales' and previous_invoice is not null and (p->>'customer') is distinct from (prev->>'customer'))) then
     perform technestus_duplicate_private.payment_lock();
     select r.payload->>'number' into invoice_case from public.app_records r where r.module='invoices' and not r.deleted
       and technestus_duplicate_private.key(r.payload->>'number')=invoice_no
       and (m='receipts' or technestus_duplicate_private.key(r.payload->>'customer') is not distinct from technestus_duplicate_private.key(p->>'customer')) limit 1;
     if invoice_case is null then raise exception 'Duplicate check: Select an existing invoice for this customer or leave the invoice blank.'; end if;
     if m='sales' and invoice_no is distinct from previous_invoice and exists (
          select 1 from public.app_records r where r.module='receipts' and not r.deleted
            and technestus_duplicate_private.key(r.payload->>'invoice')=invoice_no
       ) then
         raise exception 'Duplicate check: This invoice already has payment receipts. Review the recorded cash before linking it to a sale.';
     end if;
     if m='sales' and exists (select 1 from public.app_records r where r.module='sales' and not r.deleted and
            r.record_id<>new.record_id and technestus_duplicate_private.key(r.payload->>'invoice')=invoice_no) then
       raise exception 'Duplicate check: This invoice is already linked to a sale. Open that sale instead.';
     end if;
     new.payload:=jsonb_set(new.payload,'{invoice}',to_jsonb(invoice_case),true);
   end if;
 end if;
 if m not in ('journals','expenses','receipts') then return new; end if;
 refnorm:=technestus_duplicate_private.key(p->>'reference'); before_ref:=technestus_duplicate_private.key(prev->>'reference');
 if refnorm is null or (refnorm is not distinct from before_ref and invoice_no is not distinct from previous_invoice) then return new; end if;
 perform technestus_duplicate_private.payment_lock();
 if m='receipts' and refnorm is distinct from before_ref and exists(select 1 from public.app_records r
     where r.module='receipts' and not r.deleted and r.record_id<>new.record_id
       and technestus_duplicate_private.key(r.payload->>'reference')=refnorm) then
    raise exception 'Duplicate check: A receipt already exists for this reference. Open or reprint that receipt.';
 end if;
 posting:=m in ('journals','expenses') or (invoice_no is not null and not technestus_duplicate_private.linked_sale(invoice_no));
 if posting and (technestus_duplicate_private.payment_seen(refnorm,'manual') or
              technestus_duplicate_private.record_ref(refnorm,m,new.record_id)) then
   raise exception 'Duplicate check: This reference already has an accounting posting. Use the original entry to avoid posting it twice.';
 end if;
 return new;
end $$;

revoke all on all functions in schema technestus_duplicate_private from public, anon, authenticated;
create trigger zz_technestus_egg_balance before insert or update on public.app_records
for each row execute function technestus_duplicate_private.egg_guard();
create trigger zz_technestus_record_duplicates before insert or update on public.app_records
for each row execute function technestus_duplicate_private.record_guard();
create trigger zz_technestus_payment_duplicates before insert on public.technestus_reservation_payments
for each row execute function technestus_duplicate_private.source_payment();
create trigger zz_technestus_payment_duplicates before insert on technestus_assets_private.events
for each row execute function technestus_duplicate_private.source_payment();
create trigger zz_technestus_payment_duplicates before insert on technestus_services_private.payments
for each row execute function technestus_duplicate_private.source_payment();

create index technestus_duplicate_source_eggs on public.app_records ((payload->>'eggBatchId')) where module='hatches' and not deleted;
create index technestus_duplicate_record_refs on public.app_records (technestus_duplicate_private.key(payload->>'reference')) where not deleted and module in ('journals','expenses','receipts');
commit;
