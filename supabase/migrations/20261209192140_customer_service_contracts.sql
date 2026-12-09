begin;
create schema technestus_services_private;
revoke all on schema technestus_services_private from public,anon,authenticated;
create sequence technestus_services_private.contract_number;
create table technestus_services_private.contracts (
 id text primary key, batch text not null unique,
 kind text not null check(kind in ('hatch','brood')),
 stage text not null default 'draft' check(stage in ('draft','signed','active','completed','cancelled')),
 version integer not null default 1,
 request_id text unique, request_body jsonb,
 customer text not null, contact text not null, breed text not null, source text not null, source_ref text not null,
 linked_hatch text references technestus_services_private.contracts(id),
 quantity integer not null check(quantity between 1 and 100000),
 egg_price numeric(14,2) not null, service_price numeric(14,2) not null, transport numeric(14,2) not null, upfront numeric(16,2) not null,
 terms text not null, notes text not null,
 start_date date not null, end_date date,
 signed_date date, actual_start date, actual_transfer date, actual_end date, result integer, saleable integer,
 created_at timestamptz not null default now()
);
create index contract_hatch_allocation on technestus_services_private.contracts(linked_hatch) where linked_hatch is not null and stage<>'cancelled';
create table technestus_services_private.payments (
 payment_id bigint generated always as identity primary key,
 contract text not null references technestus_services_private.contracts(id),
 amount numeric(16,2) not null check(amount>0), paid_on date not null, reference text not null,
 actor uuid not null
);
create unique index service_payment_ref on technestus_services_private.payments(contract,lower(reference));
alter table technestus_services_private.contracts enable row level security;
alter table technestus_services_private.payments enable row level security;
revoke all on all tables in schema technestus_services_private from public,anon,authenticated;
revoke all on all sequences in schema technestus_services_private from public,anon,authenticated;

create function technestus_services_private.day(p text) returns date
language plpgsql immutable strict set search_path='' as $$
begin
 if p !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then raise exception 'Enter a valid calendar date.';end if;
 begin return p::date;exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Enter a valid calendar date.';end;
end $$;
create function technestus_services_private.amount(p text, max_amount numeric default 10000000000) returns numeric
language plpgsql immutable set search_path='' as $$
begin
 if p is null or p !~ '^[0-9]{1,11}(\.[0-9]{1,2})?$' then raise exception 'Enter a valid amount with at most two decimal places.';end if;
 if p::numeric>max_amount then raise exception 'Amount exceeds the supported limit.';end if;
 return p::numeric;
end $$;
create function technestus_services_private.qty(p text, minimum integer default 0) returns integer
language plpgsql immutable set search_path='' as $$
begin
 if p is null or p !~ '^[0-9]{1,6}$' then raise exception 'Enter a whole number of eggs or chicks.';end if;
 if p::integer<minimum or p::integer>100000 then raise exception 'Enter a valid quantity.';end if;
 return p::integer;
end $$;
create function technestus_services_private.available(p_id text,p_count integer) returns integer
language sql stable set search_path='' as $$
 select greatest(0,coalesce(p_count,0)-coalesce(sum(c.quantity),0))::integer
 from technestus_services_private.contracts c where c.linked_hatch=p_id and c.stage<>'cancelled'
$$;
create function technestus_services_private.row_json(c technestus_services_private.contracts) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',c.id,'batch',c.batch,'kind',c.kind,'stage',c.stage,'version',c.version,'customer',c.customer,'contact',c.contact,'breed',c.breed,
   'source',c.source,'sourceRef',c.source_ref,'linkedHatch',c.linked_hatch,'quantity',c.quantity,'eggPrice',c.egg_price,'servicePrice',c.service_price,'transport',c.transport,
   'eggTotal',c.quantity*c.egg_price,'serviceTotal',c.quantity*c.service_price,'total',c.quantity*(c.egg_price+c.service_price)+c.transport,'upfront',c.upfront,
   'paid',p.paid,'balance',c.quantity*(c.egg_price+c.service_price)+c.transport-p.paid,'payments',p.history,
   'terms',c.terms,'notes',c.notes,'startDate',c.start_date,'endDate',c.end_date,'signedDate',c.signed_date,
   'actualStart',c.actual_start,'actualTransfer',c.actual_transfer,'actualEnd',c.actual_end,'result',c.result,'saleable',c.saleable,
   'availableForBrood',case when c.kind='hatch' and c.stage='completed' then technestus_services_private.available(c.id,c.saleable) else 0 end,
   'plannedTransfer',case when c.kind='hatch' then coalesce(c.actual_start,c.start_date)+18 end,
   'expectedHatch',case when c.kind='hatch' then coalesce(c.actual_start,c.start_date)+21 end,'createdAt',c.created_at)
 from lateral (select coalesce(sum(x.amount),0) as paid,
   coalesce(jsonb_agg(jsonb_build_object('amount',x.amount,'date',x.paid_on,'reference',x.reference) order by x.paid_on,x.payment_id),'[]'::jsonb) as history
   from technestus_services_private.payments x where x.contract=c.id) p
$$;
create function technestus_services_private.service_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.is_admin() is distinct from true then raise exception 'Active ERP administrator access required.';end if;
 return coalesce((select jsonb_agg(technestus_services_private.row_json(c) order by created_at desc,id desc)
                  from technestus_services_private.contracts c),'[]'::jsonb);
end $$;
create function technestus_services_private.service_change(p_action text,p_id text,p_data jsonb,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 c technestus_services_private.contracts%rowtype;
 parent technestus_services_private.contracts%rowtype;
 day_today date := (now() at time zone 'Africa/Nairobi')::date;
 a_day date; q integer; payment_amount numeric; paid_amount numeric; total_amount numeric; egg_amount numeric;
 n text; ref text; calculated_start date; request_key text;
begin
 if auth.uid() is null or public.is_admin() is distinct from true then raise exception 'Active ERP administrator access required.';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>12000 then raise exception 'Provide valid contract data.';end if;
 if p_action='create' then
   if p_id is not null or p_version is not null then raise exception 'New contracts cannot specify an ID or version.';end if;
   request_key:=nullif(lower(btrim(p_data->>'requestId')),'');
   if request_key is not null then
     if request_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     then raise exception 'Invalid request reference.';end if;
     perform pg_advisory_xact_lock(hashtextextended('service-contract:'||request_key,0));
     select * into c from technestus_services_private.contracts where request_id=request_key;
     if found then
       if c.request_body is distinct from (p_data-'requestId') then raise exception 'That request reference is already used for different contract details.';end if;
       return technestus_services_private.row_json(c);
     end if;
   end if;
   c.kind:=p_data->>'kind';c.source:=p_data->>'source';
   if c.kind is null or c.kind not in ('hatch','brood') or c.source is null or
      (c.kind='hatch' and c.source not in ('farm_purchase','customer_eggs')) or
      (c.kind='brood' and c.source not in ('customer_chicks','linked_hatch'))
   then raise exception 'Choose a matching contract type and source.';end if;
   c.customer:=btrim(coalesce(p_data->>'customer',''));c.contact:=btrim(coalesce(p_data->>'contact',''));
   c.breed:=btrim(coalesce(p_data->>'breed',''));c.source_ref:=btrim(coalesce(p_data->>'sourceRef',''));
   c.terms:=btrim(coalesce(p_data->>'terms',''));c.notes:=btrim(coalesce(p_data->>'notes',''));
   if c.customer='' or length(c.customer)>150 or length(c.contact)>150 or length(c.breed)>120 or length(c.source_ref)>250 or length(c.terms)>700 or length(c.notes)>1500
   then raise exception 'Enter a customer name and keep contract details within the field limits.';end if;
   c.quantity:=technestus_services_private.qty(p_data->>'quantity',1);
   c.egg_price:=technestus_services_private.amount(coalesce(nullif(p_data->>'eggPrice',''),'0'),100000);
   if (c.source='farm_purchase' and c.egg_price<=0) or (c.source<>'farm_purchase' and c.egg_price<>0)
   then raise exception 'Enter the agreed egg price only when Technestus purchases the eggs.';end if;
   c.service_price:=technestus_services_private.amount(p_data->>'servicePrice',100000);
   c.transport:=technestus_services_private.amount(coalesce(nullif(p_data->>'transport',''),'0'),100000000);
   total_amount:=c.quantity*(c.egg_price+c.service_price)+c.transport;egg_amount:=c.quantity*c.egg_price;
   if total_amount>10000000000 then raise exception 'Total exceeds the supported limit.';end if;
   c.upfront:=case when nullif(p_data->>'upfront','') is null then total_amount else technestus_services_private.amount(p_data->>'upfront') end;
   if c.upfront<egg_amount or c.upfront>total_amount then raise exception 'Upfront payment must cover all purchased eggs and cannot exceed the total.';end if;
   if c.upfront<total_amount and c.terms='' then raise exception 'Enter the agreed payment schedule for the remaining balance.';end if;
   c.start_date:=technestus_services_private.day(nullif(p_data->>'startDate',''));
   c.end_date:=technestus_services_private.day(nullif(p_data->>'endDate',''));
   if c.start_date is null or (c.end_date is not null and c.end_date<c.start_date)
   then raise exception 'Enter valid planned dates in order.';end if;
   c.linked_hatch:=nullif(btrim(p_data->>'linkedHatch'),'');
   if c.source='linked_hatch' then
     if c.linked_hatch is null then raise exception 'Choose a completed customer hatch.';end if;
     -- A single locking order across linked draft creations serializes allocations.
     select * into parent from technestus_services_private.contracts where id=c.linked_hatch for update;
     if not found or parent.kind<>'hatch' or parent.stage<>'completed'
       or lower(parent.customer)<>lower(c.customer) or c.contact='' or lower(parent.contact)<>lower(c.contact)
     then raise exception 'Choose a completed hatch for the same customer name and contact.';end if;
     if parent.breed<>'' and c.breed<>'' and lower(parent.breed)<>lower(c.breed)
     then raise exception 'The breed must match the linked customer hatch.';end if;
     if c.breed='' then c.breed:=parent.breed;end if;
     if c.start_date<parent.actual_end then raise exception 'Brooding cannot start before the linked hatch.';end if;
     if c.quantity>technestus_services_private.available(parent.id,parent.saleable)
     then raise exception 'Not enough unallocated saleable chicks remain for this customer hatch.';end if;
   elsif c.linked_hatch is not null then raise exception 'This source does not accept a linked hatch.';end if;
   n:=nextval('technestus_services_private.contract_number')::text;n:=lpad(n,greatest(6,length(n)),'0');
   c.id:=(case when c.kind='hatch' then 'TCHC-' else 'TCBC-' end)||n;
   c.batch:=(case when c.kind='hatch' then 'TCHS-' else 'TCBSV-' end)||n;
   insert into technestus_services_private.contracts(id,batch,kind,customer,contact,breed,source,source_ref,linked_hatch,quantity,egg_price,service_price,transport,upfront,terms,notes,start_date,end_date,request_id,request_body)
   values(c.id,c.batch,c.kind,c.customer,c.contact,c.breed,c.source,c.source_ref,c.linked_hatch,c.quantity,c.egg_price,c.service_price,c.transport,c.upfront,c.terms,c.notes,c.start_date,c.end_date,request_key,case when request_key is not null then p_data-'requestId' end)
   returning * into c;
 else
   if p_action is null or p_action not in ('sign','payment','start','transfer','finish','cancel') then raise exception 'Unknown service contract action.';end if;
   select * into c from technestus_services_private.contracts where id=p_id for update;
   if not found then raise exception 'Contract not found.';end if;
   if c.version is distinct from p_version then raise exception 'Contract changed on another device. Refresh before retrying.';end if;
   if c.stage='cancelled' then raise exception 'This contract was cancelled.';end if;
   if p_action<>'cancel' then
     a_day:=technestus_services_private.day(nullif(p_data->>'date',''));
     if a_day is null or a_day>day_today then raise exception 'Enter an actual date no later than today in Kenya.';end if;
   end if;
   select coalesce(sum(amount),0) into paid_amount from technestus_services_private.payments where contract=c.id;
   total_amount:=c.quantity*(c.egg_price+c.service_price)+c.transport;
   case p_action
   when 'sign' then
     if c.stage<>'draft' then raise exception 'Only a draft can be marked signed.';end if;
     c.stage:='signed';c.signed_date:=a_day;
   when 'payment' then
     payment_amount:=technestus_services_private.amount(p_data->>'amount');
     ref:=btrim(coalesce(p_data->>'reference',''));
     if payment_amount<=0 or payment_amount>total_amount-paid_amount then raise exception 'Payment must be positive and at most the remaining balance.';end if;
     if ref='' or length(ref)>120 then raise exception 'Enter a unique payment reference or receipt number.';end if;
     if exists(select 1 from technestus_services_private.payments where contract=c.id and lower(reference)=lower(ref))
     then raise exception 'This payment reference is already recorded for the contract.';end if;
     insert into technestus_services_private.payments(contract,amount,paid_on,reference,actor) values(c.id,payment_amount,a_day,ref,auth.uid());
   when 'start' then
     if c.stage<>'signed' or a_day<c.signed_date then raise exception 'Both parties must sign before the contract starts.';end if;
     if (select coalesce(sum(amount),0) from technestus_services_private.payments where contract=c.id and paid_on<=a_day)<c.upfront
     then raise exception 'Record the required upfront payment received by the actual start date.';end if;
     if c.linked_hatch is not null then
       select actual_end into calculated_start from technestus_services_private.contracts where id=c.linked_hatch;
       if a_day<calculated_start then raise exception 'Brooding cannot start before the linked hatch.';end if;
     end if;
     c.stage:='active';c.actual_start:=a_day;
   when 'transfer' then
     if c.kind<>'hatch' or c.stage<>'active' or a_day<c.actual_start then raise exception 'Transfer must follow the actual start of an active hatch.';end if;
     c.actual_transfer:=a_day;
   when 'finish' then
     if c.stage<>'active' or a_day<coalesce(c.actual_transfer,c.actual_start) then raise exception 'Record an end date on or after the actual start or transfer.';end if;
     q:=technestus_services_private.qty(p_data->>'count');
     if q>c.quantity then raise exception 'Result count cannot exceed the contract quantity.';end if;
     if c.kind='hatch' then
       c.saleable:=technestus_services_private.qty(coalesce(nullif(p_data->>'saleable',''),'0'));
       if c.saleable>q then raise exception 'Chicks fit for brooding cannot exceed the number hatched.';end if;
     end if;
     c.stage:='completed';c.actual_end:=a_day;c.result:=q;
   when 'cancel' then
     if c.stage<>'draft' or paid_amount<>0 then raise exception 'Only an unpaid draft can be cancelled here.';end if;
     c.stage:='cancelled';
   end case;
   update technestus_services_private.contracts t set stage=c.stage,version=c.version+1,signed_date=c.signed_date,actual_start=c.actual_start,
     actual_transfer=c.actual_transfer,actual_end=c.actual_end,result=c.result,saleable=c.saleable where t.id=c.id returning t.* into c;
 end if;
 insert into public.audit_log(actor,module,record_id,action,new_value)
 values(auth.uid(),'service_contracts',c.id,p_action,jsonb_build_object('stage',c.stage,'version',c.version,'batch',c.batch));
 return technestus_services_private.row_json(c);
end $$;

-- Keep privileged implementation in an unexposed schema. The public
-- PostgREST wrappers use invoker rights and only signed-in admins pass the inner gate.
create function public.technestus_service_read() returns jsonb
language sql stable set search_path='' as $$select technestus_services_private.service_read()$$;
create function public.technestus_service_change(p_action text,p_id text,p_data jsonb,p_version integer) returns jsonb
language sql volatile set search_path='' as $$select technestus_services_private.service_change(p_action,p_id,p_data,p_version)$$;
revoke execute on all functions in schema technestus_services_private from public,anon,authenticated;
revoke execute on function public.technestus_service_read(), public.technestus_service_change(text,text,jsonb,integer) from public,anon,authenticated;
grant usage on schema technestus_services_private to authenticated;
grant execute on function technestus_services_private.service_read(), technestus_services_private.service_change(text,text,jsonb,integer) to authenticated;
grant execute on function public.technestus_service_read(), public.technestus_service_change(text,text,jsonb,integer) to authenticated;
commit;
