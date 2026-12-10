begin;
create or replace function technestus_services_private.batches_change(p_action text,p_data jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare
 b technestus_services_private.customer_batches%rowtype;
 c technestus_services_private.contracts%rowtype;
 contract_ref text; n text; submitted_version integer; previous_contract text;
begin
 if auth.uid() is null or public.is_admin() is distinct from true then raise exception 'Active ERP administrator access required.';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>5000 then raise exception 'Provide valid customer batch or contract details.';end if;
 if p_action is null or p_action not in ('register','link','unlink','remove_contract') then raise exception 'Unknown customer batch action.';end if;
 if p_action<>'register' then
   if coalesce(p_data->>'version','') !~ '^[1-9][0-9]{0,8}$' then raise exception 'Refresh the register before retrying.';end if;
   submitted_version:=(p_data->>'version')::integer;
 end if;

 if p_action='remove_contract' then
   select * into c from technestus_services_private.contracts where id=p_data->>'id' for update;
   if not found or c.removed_at is not null then raise exception 'Contract not found in the register.';end if;
   if c.version is distinct from submitted_version then raise exception 'Contract changed on another device. Refresh before retrying.';end if;
   if c.stage not in ('draft','cancelled') or c.signed_date is not null or c.actual_start is not null or c.linked_hatch is not null or
      exists(select 1 from technestus_services_private.payments p where p.contract=c.id) or
      exists(select 1 from technestus_services_private.customer_batches x where x.contract_id=c.id)
   then raise exception 'Only an unsigned, unpaid, unlinked draft or cancelled contract can be removed.';end if;
   update technestus_services_private.contracts set removed_at=clock_timestamp(),removed_by=auth.uid(),version=c.version+1 where id=c.id;
   insert into public.audit_log(actor,module,record_id,action,new_value)
    values(auth.uid(),'service_contracts',c.id,case when c.stage='draft' then 'remove_draft' else 'remove_cancelled' end,
     jsonb_build_object('version',c.version+1,'removed',true,'batch',c.batch,'previousStage',c.stage));
   return jsonb_build_object('id',c.id,'removed',true);
 end if;

 if p_action='register' then
   b.kind:=p_data->>'kind';b.customer:=btrim(coalesce(p_data->>'customer',''));b.contact:=btrim(coalesce(p_data->>'contact',''));
   b.reference:=btrim(coalesce(p_data->>'reference',''));b.quantity:=technestus_services_private.qty(p_data->>'quantity',1);
   b.batch_date:=technestus_services_private.day(nullif(p_data->>'date',''));
   if b.kind is null or b.kind not in ('hatch','brood') or b.customer='' or b.contact='' or b.reference='' or
      length(b.customer)>150 or length(b.contact)>150 or length(b.reference)>250 or b.batch_date is null then
     raise exception 'Enter a customer, matching contact, batch reference and valid date.';
   end if;
   if b.batch_date>(now() at time zone 'Africa/Nairobi')::date then raise exception 'Enter a batch date no later than today in Kenya.';end if;
 else
   select * into b from technestus_services_private.customer_batches where id=p_data->>'id' for update;
   if not found then raise exception 'Customer batch not found.';end if;
   if b.version is distinct from submitted_version then raise exception 'Batch changed on another device. Refresh before retrying.';end if;
 end if;

 previous_contract:=b.contract_id;
 contract_ref:=nullif(btrim(p_data->>'contractId'),'');
 if p_action='link' and (b.contract_id is not null or contract_ref is null) then
   raise exception 'Choose an unlinked batch and an available contract.';
 elsif p_action='unlink' then
   if b.contract_id is null then raise exception 'This batch is not linked.';end if;
   select * into c from technestus_services_private.contracts where id=b.contract_id for update;
   if not found or c.removed_at is not null or c.stage<>'draft' or c.signed_date is not null or
      exists(select 1 from technestus_services_private.payments p where p.contract=c.id)
   then raise exception 'Only an unsigned, unpaid draft batch link can be removed.';end if;
   b.contract_id:=null;
 elsif contract_ref is not null then
   -- Serialize competing batch links, payment/signing, and removal on the same contract.
   select * into c from technestus_services_private.contracts where id=contract_ref for update;
   if not found or c.removed_at is not null or c.stage not in ('draft','signed','active') then
     raise exception 'Choose an existing draft, signed or in-progress contract.';
   end if;
   if c.kind<>b.kind or lower(c.customer)<>lower(b.customer) or c.contact='' or lower(c.contact)<>lower(b.contact)
      or c.quantity<>b.quantity then
     raise exception 'The contract must match batch type, customer name, contact and quantity.';
   end if;
   if exists(select 1 from technestus_services_private.customer_batches x where x.contract_id=contract_ref) then
     raise exception 'This agreement is already linked to a customer batch.';
   end if;
   b.contract_id:=contract_ref;
 end if;

 if p_action='register' then
   n:=nextval('technestus_services_private.customer_batch_number')::text;n:=lpad(n,greatest(6,length(n)),'0');
   b.id:=(case when b.kind='hatch' then 'TCSH-' else 'TCSB-' end)||n;
   begin
     insert into technestus_services_private.customer_batches(id,kind,customer,contact,reference,quantity,batch_date,contract_id)
      values(b.id,b.kind,b.customer,b.contact,b.reference,b.quantity,b.batch_date,b.contract_id) returning * into b;
   exception when unique_violation then raise exception 'A batch with this reference or contract already exists.';end;
 else
   update technestus_services_private.customer_batches t set contract_id=b.contract_id,version=b.version+1 where t.id=b.id returning * into b;
 end if;
 insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
  values(auth.uid(),'service_batches',b.id,p_action,jsonb_build_object('contractId',previous_contract),
     jsonb_build_object('version',b.version,'kind',b.kind,'contractId',b.contract_id));
 return technestus_services_private.batch_json(b);
end $$;

commit;
