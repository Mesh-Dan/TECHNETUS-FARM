-- Retain the original in the audit trail for one explicitly identified standalone test entry.
begin;
create function public.technestus_remove_investment_test(
 p_module text,p_record_id text,p_expected_version integer,p_confirmation text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 r public.app_records%rowtype;
 expected_ref text;
 norm text;
 why text:=btrim(coalesce(p_reason,''));
 tombstone jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles
    where id=auth.uid() and active and role='super_admin') then
   raise exception 'Investment clean-up: Only the Super Admin can remove test entries.';
 end if;
 if p_module is null or p_module not in ('investors','investments','repayments')
    or p_record_id is null or p_record_id !~ '^[1-9][0-9]{0,15}$' or coalesce(p_expected_version,0)<1 then
   raise exception 'Investment clean-up: Select an entry from the current list.';
 end if;
 if char_length(why) not between 8 and 240 then
   raise exception 'Investment clean-up: Give a short reason why this is a test entry (8 to 240 characters).';
 end if;
 -- Rare owner-only operation. Never wait on active writes; ask the owner to refresh.
 lock table public.app_records in share row exclusive mode nowait;
 select * into r from public.app_records where module=p_module and record_id=p_record_id for update nowait;
 if not found or r.deleted or r.version is distinct from p_expected_version then
   raise exception 'Investment clean-up: This record changed. Refresh and review it before retrying.';
 end if;
 expected_ref:=btrim(coalesce(r.payload->>case p_module when 'investors' then 'investorId' when 'investments' then 'agreementId' else 'paymentId' end,''));
 if expected_ref='' then expected_ref:='#'||r.record_id;end if;
 if p_confirmation is distinct from ('REMOVE '||expected_ref) then
   raise exception 'Investment clean-up: Type the confirmation exactly as shown.';
 end if;
 norm:=technestus_duplicate_private.key(expected_ref);
 if p_module='investors' and norm is not null and exists(
   select 1 from public.app_records x where not x.deleted and x.module in ('investments','repayments')
   and technestus_duplicate_private.key(x.payload->>'investorId')=norm)
 then raise exception 'Investment clean-up: This investor has linked agreements or repayments and is protected.';end if;
 if p_module='investments' and norm is not null and exists(
   select 1 from public.app_records x where not x.deleted and x.module='repayments'
   and technestus_duplicate_private.key(x.payload->>'agreementId')=norm)
 then raise exception 'Investment clean-up: This agreement has linked repayments and is protected.';end if;
 if p_module='repayments' and exists(
   select 1 from public.app_records x where not x.deleted and x.module='investments'
   and technestus_duplicate_private.key(x.payload->>'agreementId')=technestus_duplicate_private.key(r.payload->>'agreementId'))
 then raise exception 'Investment clean-up: This repayment is linked to an agreement and is protected.';end if;
 if p_module in ('investments','repayments') and norm is not null and (
   exists(select 1 from public.app_records x where not x.deleted and x.module in ('journals','receipts','expenses','payables')
     and (technestus_duplicate_private.key(x.payload->>'reference')=norm
       or technestus_duplicate_private.key(x.payload->>'billId')=norm
       or technestus_duplicate_private.key(x.payload->>'number')=norm))
   or technestus_duplicate_private.payment_seen(norm,'investment-test')
   or exists(select 1 from technestus_services_private.payments x where technestus_duplicate_private.key(x.reference)=norm))
 then raise exception 'Investment clean-up: A matching financial reference already exists. Review it before removing anything.';end if;
 tombstone:=r.payload||jsonb_build_object('testCleanup',jsonb_build_object('reason',why,'actor',auth.uid(),'at',now()));
 -- Standard month-end and existing table guards still run on this update.
 update public.app_records set payload=tombstone,deleted=true,version=r.version+1,updated_at=now(),updated_by=auth.uid()
 where module=p_module and record_id=p_record_id;
 insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
 values(auth.uid(),p_module,p_record_id,'delete',r.payload,tombstone);
 return jsonb_build_object('status','ok','version',r.version+1);
exception when lock_not_available then
 raise exception 'Investment clean-up: Shared records are busy. Refresh before trying again.';
end;
$$;
revoke all on function public.technestus_remove_investment_test(text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.technestus_remove_investment_test(text,text,integer,text,text) to authenticated;
commit;
