begin;
create schema technestus_assets_private;
revoke all on schema technestus_assets_private from public,anon,authenticated;
create sequence technestus_assets_private.journal_ids as bigint start with 8800000000000000 maxvalue 8899999999999999;
create table technestus_assets_private.targets (
 id uuid primary key, name text not null check(length(name) between 1 and 100), supplier text not null check(length(supplier)<=100),
 cost numeric(14,2) not null check(cost>0), paid numeric(14,2) not null default 0 check(paid>=0 and paid<=cost),
 target_on date, received_on date, last_posted date, created_at timestamptz not null default now()
);
create table technestus_assets_private.plans (
 hatch text primary key, target uuid not null references technestus_assets_private.targets,
 label text not null, units integer not null check(units>0), price numeric(14,2) not null check(price>0),
 costs numeric(14,2) not null check(costs>=0), share numeric(5,2) not null check(share>0 and share<=100)
);
create index asset_plans_by_target on technestus_assets_private.plans(target);
create table technestus_assets_private.events (
 id uuid primary key, target uuid not null references technestus_assets_private.targets,
 seq bigint generated always as identity, journal_id bigint not null unique, day date not null,
 kind text not null check(kind in ('payment','receive','reverse')),
 amount numeric(14,2) not null, hatch text, method text, reference text not null, journal jsonb not null,
 reverses uuid unique references technestus_assets_private.events(id),
 check((kind='reverse')=(reverses is not null))
);
create index asset_events_by_target on technestus_assets_private.events(target,seq desc);
create unique index unique_asset_payment_reference on technestus_assets_private.events(lower(reference),method) where kind='payment';
create table technestus_assets_private.requests (
 id uuid primary key, actor uuid not null, action text not null, target uuid, body jsonb not null, result uuid not null
);
alter table technestus_assets_private.targets enable row level security;
alter table technestus_assets_private.plans enable row level security;
alter table technestus_assets_private.events enable row level security;
alter table technestus_assets_private.requests enable row level security;
revoke all on all tables in schema technestus_assets_private from public,anon,authenticated;
revoke all on all sequences in schema technestus_assets_private from public,anon,authenticated;

create function technestus_assets_private.collected(p_hatch text) returns numeric
language sql stable set search_path='' as $$
 select coalesce(sum(case when coalesce(s.payload->>'paid','') ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$'
 then (s.payload->>'paid')::numeric else 0 end),0)
 from public.app_records s
 join public.technestus_reservations r on r.sale_id=s.record_id and r.stage='closed'
 where s.module='sales' and not s.deleted and s.payload->>'farmHatchId'=p_hatch
   and r.payload->>'outside'='0';
$$;
create function technestus_assets_private.used(p_hatch text) returns numeric
language sql stable set search_path='' as $$
 select coalesce(sum(e.amount),0) from technestus_assets_private.events e
 where e.hatch=p_hatch and e.kind='payment' and not exists(select 1 from technestus_assets_private.events x where x.reverses=e.id);
$$;

create function public.technestus_asset_targets_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sales_ok boolean;
begin
 if auth.uid() is null or public.can_module('expenses',false) is not true then raise exception 'Accounting access required'; end if;
 sales_ok:=public.can_module('sales',false) is true and public.can_module('hatches',false) is true;
 return jsonb_build_object('today',(now() at time zone 'Africa/Nairobi')::date,
  'targets',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from technestus_assets_private.targets t),'[]'),
  'plans',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('collected',case when sales_ok then technestus_assets_private.collected(p.hatch) end,
    'used',technestus_assets_private.used(p.hatch)) order by p.label)
    from technestus_assets_private.plans p),'[]'),
  'events',coalesce((select jsonb_agg((to_jsonb(e)-'journal')||jsonb_build_object('reversed',exists(select 1 from technestus_assets_private.events x where x.reverses=e.id)) order by e.seq desc)
    from technestus_assets_private.events e),'[]'));
end;
$$;

create function public.technestus_asset_target_write(p_id uuid,p_action text,p_target uuid,p_body jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid(); req technestus_assets_private.requests; t technestus_assets_private.targets;
 prior technestus_assets_private.events; n date:=(now() at time zone 'Africa/Nairobi')::date; posting date;
 asset_id uuid; reversal uuid; obj jsonb; lns jsonb; j bigint; a numeric; up numeric; costs numeric; portion numeric;
 qty integer; label text; ref text; how text; bank text; hatch_id text; heading text;
begin
 if who is null or public.can_module('expenses',true) is not true then raise exception 'Accounting edit access required';end if;
 if p_id is null or p_action is null or p_action not in('create','edit','plan','unplan','payment','receive','reverse')
   or jsonb_typeof(p_body) is distinct from 'object' or octet_length(p_body::text)>4096 then raise exception 'Invalid asset target entry';end if;
 if p_action in('payment','receive','reverse') and public.can_module('journals',true) is not true then raise exception 'Journal edit access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('technestus_asset_request:'||p_id::text,0));
 select * into req from technestus_assets_private.requests where id=p_id;
 if found then
   if req.actor<>who or req.action<>p_action or req.target is distinct from p_target or req.body<>p_body then raise exception 'This request reference has different details';end if;
   return req.result;
 end if;
 asset_id:=coalesce(p_target,p_id);
 if p_action<>'create' then
   select * into t from technestus_assets_private.targets where id=asset_id for update;
   if not found then raise exception 'Choose an existing asset target';end if;
 end if;
 if p_action in('create','edit') then
   label:=btrim(coalesce(p_body->>'name','')); ref:=btrim(coalesce(p_body->>'supplier',''));
   if length(label) not between 1 and 100 or length(ref)>100
      or coalesce(p_body->>'cost','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'Enter an asset name and valid purchase price';end if;
   a:=(p_body->>'cost')::numeric;
   if a<=0 then raise exception 'Enter a positive purchase price';end if;
   posting:=public.technestus_period_date(p_body->>'target_on');
   if nullif(p_body->>'target_on','') is not null and posting is null then raise exception 'Enter a valid target date';end if;
   if p_action='create' then
     if p_target is not null then raise exception 'Invalid new-target reference';end if;
     insert into technestus_assets_private.targets(id,name,supplier,cost,target_on) values(asset_id,label,ref,a,posting);
   else
     if t.last_posted is not null and (a<>t.cost or ref<>t.supplier) then raise exception 'The supplier and price are locked after a ledger posting';end if;
     update technestus_assets_private.targets set name=label,supplier=ref,cost=a,target_on=posting where id=asset_id;
   end if;
 elsif p_action in('plan','unplan') then
   if public.can_module('hatches',false) is not true then raise exception 'Hatchery view access required';end if;
   hatch_id:=coalesce(p_body->>'hatch','');
   if hatch_id !~ '^[1-9][0-9]{0,15}$' then raise exception 'Choose a recorded hatch batch';end if;
   perform pg_advisory_xact_lock(hashtextextended('technestus_asset_hatch:'||hatch_id,0));
   if exists(select 1 from technestus_assets_private.plans where hatch=hatch_id and target<>asset_id)
     then raise exception 'This batch is already assigned to another asset';end if;
   if p_action='unplan' then
     if technestus_assets_private.used(hatch_id)>0 then raise exception 'This batch already funded a posted payment';end if;
     delete from technestus_assets_private.plans where hatch=hatch_id and target=asset_id;
   else
     select left(concat_ws(' · ',nullif(payload->>'batch',''),nullif(payload->>'breed',''),nullif(payload->>'setDate','')),220) into label
     from public.app_records where module='hatches' and record_id=hatch_id and not deleted;
     if not found or coalesce(label,'')='' then raise exception 'Choose a recorded hatch batch';end if;
     if coalesce(p_body->>'units','') !~ '^[0-9]{1,6}$' or coalesce(p_body->>'price','') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$'
     or coalesce(p_body->>'costs','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or coalesce(p_body->>'share','') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
     then raise exception 'Enter valid chick estimates, selling price, cash costs and a percentage';end if;
     qty:=(p_body->>'units')::int; up:=(p_body->>'price')::numeric; costs:=(p_body->>'costs')::numeric; portion:=(p_body->>'share')::numeric;
     if qty<=0 or up<=0 or portion<=0 or portion>100 then raise exception 'Enter positive chicks and price, and a share from 0.01 to 100';end if;
     insert into technestus_assets_private.plans(hatch,target,label,units,price,costs,share)
     values(hatch_id,asset_id,label,qty,up,costs,portion)
     on conflict(hatch) do update set label=excluded.label,units=excluded.units,price=excluded.price,costs=excluded.costs,share=excluded.share;
   end if;
 else
   if t.supplier='' then raise exception 'Enter the supplier on the target before posting';end if;
   posting:=public.technestus_period_date(p_body->>'date'); ref:=btrim(coalesce(p_body->>'reference',''));
   if posting is null or posting>n or (t.last_posted is not null and posting<t.last_posted) then raise exception 'Use a valid posting date no earlier than the last asset posting';end if;
   if length(ref) not between 1 and 120 then raise exception 'Enter a payment reference, supplier invoice number or correction reason';end if;
   if p_action='payment' then
     if coalesce(p_body->>'amount','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'Enter a valid instalment amount';end if;
     a:=(p_body->>'amount')::numeric; how:=p_body->>'method'; hatch_id:=nullif(p_body->>'hatch','');
     if a<=0 or a>t.cost-t.paid then raise exception 'The payment must be positive and cannot exceed the outstanding amount';end if;
     if how is null or how not in('cash','mpesa','bank') then raise exception 'Choose Cash, M-Pesa or Bank';end if;
     if exists(select 1 from technestus_assets_private.events where kind='payment' and method=how and lower(reference)=lower(ref)) then raise exception 'That payment reference is already recorded';end if;
     if hatch_id is not null then
       if public.can_module('sales',false) is not true or public.can_module('hatches',false) is not true then raise exception 'Farm and Sales view required for a linked batch payment';end if;
       if not exists(select 1 from technestus_assets_private.plans where hatch=hatch_id and target=asset_id) then raise exception 'Choose a batch assigned to this asset';end if;
       if a>greatest(0,technestus_assets_private.collected(hatch_id)-technestus_assets_private.used(hatch_id)) then raise exception 'That payment exceeds the unassigned recorded collections from this batch';end if;
     end if;
     bank:=case how when 'cash' then '1000' else '1010' end;
     heading:=case when t.received_on is null then 'Asset supplier deposit' else 'Asset payable instalment' end;
     lns:=jsonb_build_array(jsonb_build_object('account',case when t.received_on is null then '1410' else '2000' end,'debit',a,'credit',0),jsonb_build_object('account',bank,'debit',0,'credit',a));
     update technestus_assets_private.targets set paid=paid+a,last_posted=posting where id=asset_id;
   elsif p_action='receive' then
     if t.received_on is not null then raise exception 'This asset was already recorded as received';end if;
     a:=t.cost; heading:='Fixed asset received';
     lns:=jsonb_build_array(jsonb_build_object('account','1300','debit',a,'credit',0));
     if t.paid>0 then lns:=lns||jsonb_build_array(jsonb_build_object('account','1410','debit',0,'credit',t.paid));end if;
     if a>t.paid then lns:=lns||jsonb_build_array(jsonb_build_object('account','2000','debit',0,'credit',a-t.paid));end if;
     update technestus_assets_private.targets set received_on=posting,last_posted=posting where id=asset_id;
   else
     select * into prior from technestus_assets_private.events e
       where target=asset_id and kind<>'reverse' and not exists(select 1 from technestus_assets_private.events x where x.reverses=e.id)
       order by seq desc limit 1;
     if not found or (p_body->>'event') is distinct from prior.id::text then raise exception 'Only the latest active asset posting can be reversed';end if;
     reversal:=prior.id; a:=prior.amount; heading:='Reversal of asset posting';
     select jsonb_agg(jsonb_build_object('account',x->>'account','debit',x->'credit','credit',x->'debit'))
       into lns from jsonb_array_elements(prior.journal->'lines') x;
     update technestus_assets_private.targets set paid=paid-case when prior.kind='payment' then a else 0 end,
       received_on=case when prior.kind='receive' then null else received_on end,last_posted=posting where id=asset_id;
   end if;
   j:=nextval('technestus_assets_private.journal_ids'::regclass);
   obj:=jsonb_build_object('id',j,'assetTargetEvent',p_id,'date',posting,'description',heading||' · '||t.name,'reference',ref,'lines',lns);
   insert into technestus_assets_private.events(id,target,journal_id,day,kind,amount,hatch,method,reference,journal,reverses)
   values(p_id,asset_id,j,posting,p_action,a,hatch_id,how,ref,obj,reversal);
   insert into public.app_records(module,record_id,payload,deleted,version,updated_by) values('journals',j::text,obj,false,1,who);
   insert into public.audit_log(actor,module,record_id,action,old_value,new_value) values(who,'journals',j::text,'create',null,obj);
 end if;
 insert into technestus_assets_private.requests values(p_id,who,p_action,p_target,p_body,asset_id);
 insert into public.audit_log(actor,module,record_id,action,new_value)
 values(who,'asset_targets',asset_id::text,p_action,jsonb_build_object('details',p_body,'journal',j));
 return asset_id;
end;
$$;

create function technestus_assets_private.protect_journal() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.module='journals' and old.payload ? 'assetTargetEvent' then
   raise exception 'Reverse managed asset journals from Asset Purchase Targets';
 end if;
 if tg_op<>'DELETE' and new.module='journals' and new.payload ? 'assetTargetEvent' and
   not exists(select 1 from technestus_assets_private.events e where e.journal_id::text=new.record_id and e.journal=new.payload and not new.deleted)
 then raise exception 'Invalid managed asset journal';end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
create trigger technestus_asset_journal_guard before insert or update or delete on public.app_records
for each row execute function technestus_assets_private.protect_journal();
revoke all on all functions in schema technestus_assets_private from public,anon,authenticated;
revoke all on function public.technestus_asset_targets_read(),public.technestus_asset_target_write(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.technestus_asset_targets_read(),public.technestus_asset_target_write(uuid,text,uuid,jsonb) to authenticated;
commit;
