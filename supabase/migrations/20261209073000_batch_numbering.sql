begin;
create schema technestus_batch_no_private;
revoke all on schema technestus_batch_no_private from public,anon,authenticated;

create table technestus_batch_no_private.series (
 section text primary key check(section in ('eggs','hatches','brooding','birds','outside')),
 prefix text not null unique check(prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
 next_no integer not null default 1 check(next_no between 1 and 1000000000)
);
create table technestus_batch_no_private.prefixes (
 prefix text primary key check(prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
 section text not null references technestus_batch_no_private.series(section)
);
create table technestus_batch_no_private.issued (
 section text not null references technestus_batch_no_private.series(section),
 record_id text not null,
 code text not null unique,
 primary key(section,record_id)
);
alter table technestus_batch_no_private.series enable row level security;
alter table technestus_batch_no_private.prefixes enable row level security;
alter table technestus_batch_no_private.issued enable row level security;
revoke all on all tables in schema technestus_batch_no_private from public,anon,authenticated;
insert into technestus_batch_no_private.series(section,prefix) values
 ('eggs','TCEG'),('hatches','TCHT'),('brooding','TCBR'),('birds','TCBS'),('outside','TCOS');
insert into technestus_batch_no_private.prefixes select prefix,section from technestus_batch_no_private.series;

alter table public.technestus_outside_lots add column batch_number text;
create unique index technestus_outside_number_unique on public.technestus_outside_lots(batch_number) where batch_number is not null;

-- Also consider deleted/historical records; do not recycle a number already used on a label.
create function technestus_batch_no_private.legacy_high(p_prefix text) returns integer
language sql stable set search_path='' as $$
 select coalesce(max(split_part(code,'-',2)::int),0) from (
   select upper(btrim(payload->>'batch')) as code
   from public.app_records where module in ('eggs','hatches','brooding','birds')
   union all select upper(btrim(a.old_value->>'batch')) from public.audit_log a
     where a.module in ('eggs','hatches','brooding','birds') and a.old_value ? 'batch'
   union all select upper(btrim(a.new_value->>'batch')) from public.audit_log a
     where a.module in ('eggs','hatches','brooding','birds') and a.new_value ? 'batch'
   union all select code from technestus_batch_no_private.issued
   union all select upper(btrim(reference)) from public.technestus_outside_lots
 ) rows
 where code ~ ('^'||p_prefix||'-[0-9]{1,9}$')
$$;
update technestus_batch_no_private.series s set next_no=technestus_batch_no_private.legacy_high(s.prefix)+1;

create function technestus_batch_no_private.issue(p_section text,p_record text) returns text
language plpgsql set search_path='' as $$
declare s technestus_batch_no_private.series; n integer; result text;
begin
 select * into s from technestus_batch_no_private.series where section=p_section for update;
 if not found then raise exception 'Unknown batch numbering section';end if;
 select code into result from technestus_batch_no_private.issued where section=p_section and record_id=p_record;
 if found then return result;end if;
 n:=s.next_no;
 loop
   if n>999999999 then raise exception 'The batch number range is exhausted'; end if;
   result:=s.prefix||'-'||lpad(n::text,greatest(3,length(n::text)),'0');
   exit when not exists(select 1 from technestus_batch_no_private.issued where code=result)
     and not exists(select 1 from public.app_records where module in('eggs','hatches','brooding','birds') and upper(btrim(payload->>'batch'))=result)
     and not exists(select 1 from public.technestus_outside_lots where upper(btrim(reference))=result);
   n:=n+1;
 end loop;
 insert into technestus_batch_no_private.issued(section,record_id,code) values(p_section,p_record,result);
 update technestus_batch_no_private.series set next_no=n+1 where section=p_section;
 return result;
end;
$$;

create function technestus_batch_no_private.number_farm_batch() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text;
begin
 if tg_op='INSERT' then
   if new.module in('eggs','hatches','brooding','birds') and not new.deleted then
     k:=technestus_batch_no_private.issue(new.module,new.record_id);
     new.payload:=jsonb_set(new.payload,'{batch}',to_jsonb(k),true);
   end if;
   return new;
 end if;
 if old.module in('eggs','hatches','brooding','birds') then
   select code into k from technestus_batch_no_private.issued where section=old.module and record_id=old.record_id;
   if found and (old.module<>new.module or old.record_id<>new.record_id) then raise exception 'The generated batch identity cannot change';end if;
   if found and not new.deleted then
     new.payload:=jsonb_set(new.payload,'{batch}',to_jsonb(k),true);
   elsif not new.deleted and not old.deleted and upper(btrim(new.payload->>'batch')) is distinct from upper(btrim(old.payload->>'batch'))
      and exists(select 1 from technestus_batch_no_private.issued where code=upper(btrim(new.payload->>'batch'))) then
     raise exception 'That batch number is already assigned';
   elsif not new.deleted and old.payload ? 'batch' then
     -- Keep historical display numbers unchanged without breaking other edits from an older device.
     new.payload:=jsonb_set(new.payload,'{batch}',old.payload->'batch',true);
   end if;
 end if;
 return new;
end;
$$;
-- Run before existing batch guard so a legacy client cannot overwrite a generated label on update.
create trigger aaa_technestus_auto_batch_number before insert or update on public.app_records
for each row execute function technestus_batch_no_private.number_farm_batch();

create function technestus_batch_no_private.number_outside_batch() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   new.batch_number:=technestus_batch_no_private.issue('outside',new.id::text);
 else new.batch_number:=old.batch_number;
 end if;
 return new;
end;
$$;
create trigger technestus_auto_outside_number before insert or update on public.technestus_outside_lots
for each row execute function technestus_batch_no_private.number_outside_batch();

create function technestus_batch_no_private.audit_number() returns trigger
language plpgsql security definer set search_path='' as $$
declare m text; k text; number text;
begin
 if TG_TABLE_NAME='app_records' then
   if new.module not in ('eggs','hatches','brooding','birds') or new.deleted then return new;end if;
   m:=new.module;k:=new.record_id;number:=new.payload->>'batch';
 else m:='outside';k:=new.id::text;number:=new.batch_number;
 end if;
 if auth.uid() is not null and number is not null then
   insert into public.audit_log(actor,module,record_id,action,new_value)
   values(auth.uid(),case when m='outside' then 'outsourced_batches' else m end,k,'batch_number_assigned',jsonb_build_object('batch',number));
 end if;
 return new;
end;
$$;
create trigger technestus_audit_batch_number after insert on public.app_records
for each row execute function technestus_batch_no_private.audit_number();
create trigger technestus_audit_outside_number after insert on public.technestus_outside_lots
for each row execute function technestus_batch_no_private.audit_number();

create function technestus_batch_no_private.owner() returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and active and role='super_admin');
$$;
create function public.technestus_batch_number_settings() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not technestus_batch_no_private.owner() then raise exception 'Only the Super Admin can manage batch numbers';end if;
 return (select jsonb_agg(to_jsonb(s) order by array_position(array['eggs','hatches','brooding','birds','outside'],s.section))
   from technestus_batch_no_private.series s);
end;
$$;
create function public.technestus_batch_number_config(p_section text,p_prefix text,p_next integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s technestus_batch_no_private.series; result technestus_batch_no_private.series; old_section text;
begin
 if not technestus_batch_no_private.owner() then raise exception 'Only the Super Admin can manage batch numbers';end if;
 if p_prefix is null or p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$' or p_next is null or p_next not between 1 and 999999999
 then raise exception 'Enter a valid prefix and next number';end if;
 select * into s from technestus_batch_no_private.series where section=p_section for update;
 if not found then raise exception 'Choose a batch section';end if;
 insert into technestus_batch_no_private.prefixes(prefix,section) values(p_prefix,p_section) on conflict(prefix) do nothing;
 select section into old_section from technestus_batch_no_private.prefixes where prefix=p_prefix;
 if old_section<>p_section then raise exception 'That prefix belongs to another batch section';end if;
 if p_next<s.next_no then raise exception 'The next number cannot move backward; refresh and check the latest number';end if;
 update technestus_batch_no_private.series set prefix=p_prefix,
   next_no=greatest(p_next,technestus_batch_no_private.legacy_high(p_prefix)+1)
 where section=p_section returning * into result;
 insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
 values(auth.uid(),'batch_number_settings',p_section,'update',to_jsonb(s),to_jsonb(result));
 return to_jsonb(result);
end;
$$;
create function public.technestus_numbered_outside_lots() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.can_module('birds',false) is not true or public.can_module('sales',false) is not true
 then raise exception 'Farm and Sales view access required for outsourced batches';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id::text,'batch',batch_number,'breed',breed,'supplier',supplier,'received',received,'reference',reference) order by id desc)
   from public.technestus_outside_lots),'[]');
end;
$$;
revoke all on all functions in schema technestus_batch_no_private from public,anon,authenticated;
revoke all on function public.technestus_batch_number_settings(),public.technestus_batch_number_config(text,text,integer),public.technestus_numbered_outside_lots() from public,anon,authenticated;
grant execute on function public.technestus_batch_number_settings(),public.technestus_batch_number_config(text,text,integer),public.technestus_numbered_outside_lots() to authenticated;

CREATE OR REPLACE FUNCTION public.technestus_batch_trace_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR public.can_module('hatches',false) IS DISTINCT FROM true OR public.can_module('sales',false) IS DISTINCT FROM true
 OR public.can_module('expenses',false) IS DISTINCT FROM true OR public.can_module('birds',false) IS DISTINCT FROM true
 OR public.can_module('brooding',false) IS DISTINCT FROM true OR public.can_module('eggs',false) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Farm, Sales and Accounting view access required'; END IF;
 RETURN jsonb_build_object(
  'today',(now() AT TIME ZONE 'Africa/Nairobi')::date,
  'eggs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'label',payload->>'batch','supplier',payload->>'source','count',payload->>'quantity')) FROM public.app_records WHERE module='eggs' AND NOT deleted),'[]'),
  'hatches',coalesce((SELECT jsonb_agg(jsonb_build_object('id',h.record_id,'egg',h.payload->>'eggBatchId','label',h.payload->>'batch','breed',h.payload->>'breed','born',h.payload->>'actualHatchDate',
    'set',h.payload->>'setDate','eggsSet',h.payload->>'eggsSet','hatched',h.payload->>'hatched','saleable',b.saleable,'eggCost',b.egg_cost,'hatchCost',b.other_cost,
    'moved',coalesce((SELECT sum(m.quantity) FROM public.technestus_batch_movements m WHERE m.from_module='hatches' AND m.hatch_id=h.record_id),0)))
    FROM public.app_records h LEFT JOIN public.technestus_hatch_cost_basis b ON b.hatch_id=h.record_id WHERE h.module='hatches' AND NOT h.deleted),'[]'),
  'brooding',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'hatch',payload->>'chainHatchId','count',payload->>'current',
     'feed',payload->>'feedCost','med',payload->>'medCost','other',payload->>'otherCost')) FROM public.app_records WHERE module='brooding' AND NOT deleted AND payload ? 'chainHatchId'),'[]'),
  'stock',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.record_id,'hatch',s.payload->>'chainHatchId','label',s.payload->>'batch','born',s.payload->>'hatchDate','count',s.payload->>'quantity',
    'unit',s.payload->>'unitCost','free',greatest(0,(s.payload->>'quantity')::int
     -coalesce((SELECT sum((r.payload->>'quantity')::int-(r.payload->>'outside')::int) FROM public.technestus_reservations r WHERE r.stage='open' AND r.payload->>'stock'=s.record_id),0)
     -coalesce((SELECT sum(q.own_qty) FROM public.technestus_customer_quotes q WHERE q.stage='quoted' AND q.hold_until>now() AND q.expires_at>now() AND q.stock_id=s.record_id),0))))
    FROM public.app_records s WHERE module='birds' AND NOT deleted AND s.payload ? 'chainHatchId' AND s.payload->>'quantity' ~ '^[0-9]{1,7}$'),'[]'),
  'movements',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id::text,'hatch',hatch_id,'from',from_module,'source',from_id,'to',to_module,'quantity',quantity,'cost',value,'date',moved_on) ORDER BY moved_on,id)
    FROM public.technestus_batch_movements),'[]'),
  'outside',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id::text,'supplier',l.supplier,'breed',l.breed,'born',l.born,'received',l.received,'count',l.quantity,'cost',l.total_cost,'reference',l.reference,'batchNumber',l.batch_number,
    'held',coalesce((SELECT sum(a.quantity) FROM public.technestus_outside_allocations a JOIN public.technestus_reservations b ON b.id=a.booking AND b.stage='open' WHERE a.lot=l.id),0)))
    FROM public.technestus_outside_lots l),'[]'),
  'allocations',coalesce((SELECT jsonb_agg(jsonb_build_object('booking',a.booking::text,'lot',a.lot::text,'quantity',a.quantity,'cost',a.cost))
    FROM public.technestus_outside_allocations a JOIN public.technestus_reservations r ON r.id=a.booking WHERE r.stage IN ('open','closed')),'[]'),
  'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id::text,'stage',r.stage,'date',coalesce(r.pickup_date::text,r.payload->>'date'),'customer',case when r.stage='open' then r.payload->>'customer' end,'stock',r.payload->>'stock',
   'quantity',r.payload->>'quantity','outside',r.payload->>'outside','price',r.payload->>'price','sale',r.sale_id,'posted',r.payload->'posted','version',r.version,
   'hatch',s.payload->>'farmHatchId','farmCost',s.payload->>'farmBirdCost','farmQty',s.payload->>'farmChicksSold','paid',s.payload->>'paid','balance',s.payload->>'balance'))
   FROM public.technestus_reservations r LEFT JOIN public.app_records s ON s.module='sales' AND s.record_id=r.sale_id AND NOT s.deleted
   WHERE r.stage IN ('open','closed')),'[]'),
  'expenses',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.record_id,'date',e.payload->>'date','category',e.payload->>'category',
    'label',e.payload->>'description','amount',e.payload->>'amount','hatch',l.hatch,'lot',l.outside_lot::text))
    FROM public.app_records e LEFT JOIN public.technestus_batch_expense_links l ON l.expense=e.record_id WHERE e.module='expenses' AND NOT e.deleted),'[]'));
END;
$$;

commit;
