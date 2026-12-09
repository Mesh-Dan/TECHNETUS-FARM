create schema if not exists technestus_feed_private;
revoke all on schema technestus_feed_private from public, anon, authenticated;

create table technestus_feed_private.stock (
  feed_key text primary key,
  feed_name text not null,
  reorder_kg numeric(12,3) check (reorder_kg >= 0),
  kg numeric(15,3) not null check (kg >= 0),
  value_ksh numeric(17,2) not null check (value_ksh >= 0)
);
create table technestus_feed_private.moves (
  move_id uuid primary key,
  feed_key text references technestus_feed_private.stock(feed_key),
  day date not null,
  kind text not null check (kind in ('receive','issue','expense')),
  kg numeric(12,3) not null check (kg >= 0),
  amount numeric(17,2) not null check (amount >= 0),
  batch_kind text,
  batch_id text,
  batch_label text,
  detail text not null,
  actor uuid not null,
  posted_at timestamptz not null default clock_timestamp(),
  check ((kind='expense' and kg=0 and feed_key is null) or (kind<>'expense' and kg>0 and feed_key is not null)),
  check ((kind='issue')=(batch_kind is not null and batch_id is not null and batch_label is not null))
);
create index feed_moves_recent_idx on technestus_feed_private.moves(posted_at desc);
create index feed_moves_batch_idx on technestus_feed_private.moves(batch_kind,batch_id) where kind='issue';
alter table technestus_feed_private.stock enable row level security;
alter table technestus_feed_private.moves enable row level security;
revoke all on all tables in schema technestus_feed_private from public,anon,authenticated;

create function technestus_feed_private.allowed(p_group text,p_module text,p_write boolean) returns boolean
language sql stable set search_path='' as $$
  select coalesce((select p.active and (
    p.role='super_admin' or
    case jsonb_typeof(p.permissions)
      when 'array' then p.permissions ? p_module and (not p_write or p_module=any(p.write_permissions))
      when 'object' then (p.permissions #> array[p_group,'read'] = 'true'::jsonb and
        (not p_write or p.permissions #> array[p_group,'write'] = 'true'::jsonb))
      else false end)
    from public.profiles p where p.id=auth.uid()),false);
$$;

create function public.technestus_feeding_read() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_cost boolean := technestus_feed_private.allowed('accounting','expenses',false);
begin
  if not (technestus_feed_private.allowed('farm','birds',false) or technestus_feed_private.allowed('farm','brooding',false)) then
    raise exception 'Feeding access denied.';
  end if;
  return jsonb_build_object('costs',v_cost,
    'spending',case when v_cost then (select jsonb_build_object('purchases',coalesce(sum(amount) filter(where kind='receive'),0),'extras',coalesce(sum(amount) filter(where kind='expense'),0)) from technestus_feed_private.moves) end,
    'canReceive',technestus_feed_private.allowed('accounting','expenses',true) and
      (technestus_feed_private.allowed('farm','birds',true) or technestus_feed_private.allowed('farm','brooding',true)),
    'stock',coalesce((select jsonb_agg(jsonb_build_object('feed',s.feed_name,'key',s.feed_key,'kg',s.kg,'reorder',s.reorder_kg,
        'cost',case when v_cost then s.value_ksh end) order by s.feed_name)
      from technestus_feed_private.stock s),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(jsonb_build_object('kind',r.module,'id',r.record_id,'label',
        coalesce(nullif(r.payload->>'batch',''),nullif(r.payload->>'batchId',''),r.record_id),
        'breed',r.payload->>'breed') order by r.module,r.payload->>'batch',r.record_id)
      from public.app_records r where not r.deleted and r.module in ('birds','brooding')
        and technestus_feed_private.allowed('farm',r.module,true)
        and case when coalesce(r.payload->>'current',r.payload->>'quantity','') ~ '^[0-9]{1,16}(\.[0-9]+)?$'
          then coalesce(r.payload->>'current',r.payload->>'quantity')::numeric>0 else false end),'[]'::jsonb),
    'moves',coalesce((select jsonb_agg(jsonb_build_object('day',r.day,'kind',r.kind,'feed',r.feed_name,'kg',r.kg,
        'cost',case when v_cost then r.amount end,'batch',r.batch_label,'detail',
        case when r.kind='issue' or v_cost then r.detail end) order by r.posted_at desc)
      from (select m.*,s.feed_name from technestus_feed_private.moves m left join technestus_feed_private.stock s using(feed_key)
        where m.kind='receive' or (m.kind='expense' and v_cost) or (m.kind='issue' and technestus_feed_private.allowed('farm',m.batch_kind,false))
        order by m.posted_at desc limit 100) r),'[]'::jsonb),
    'totals',coalesce((select jsonb_agg(jsonb_build_object('kind',r.batch_kind,'id',r.batch_id,'batch',r.label,'kg',r.kg,
        'cost',case when v_cost then r.amount end) order by r.label,r.batch_id)
      from (select m.batch_kind,m.batch_id,max(m.batch_label) as label,sum(m.kg) kg,sum(m.amount) amount
        from technestus_feed_private.moves m where m.kind='issue' and technestus_feed_private.allowed('farm',m.batch_kind,false)
        group by m.batch_kind,m.batch_id) r),'[]'::jsonb));
end;
$$;

create function public.technestus_feeding_post(p_id uuid,p_kind text,p_day date,p_feed text,p_kg numeric,
  p_cost numeric,p_batch_kind text,p_batch_id text,p_detail text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_feed,'')),'[[:space:]]+',' ','g');
  v_key text;
  v_detail text := btrim(coalesce(p_detail,''));
  v_stock technestus_feed_private.stock%rowtype;
  v_prev technestus_feed_private.moves%rowtype;
  v_batch text;
  v_amount numeric;
begin
  if p_kind in ('receive','expense','reorder') then
    if not (technestus_feed_private.allowed('accounting','expenses',true) and
      (technestus_feed_private.allowed('farm','birds',true) or technestus_feed_private.allowed('farm','brooding',true))) then
      raise exception 'Receiving feed requires Farm and Accounting edit access.';
    end if;
  elsif p_kind='issue' then
    if p_batch_kind is null or p_batch_kind not in ('birds','brooding') or not technestus_feed_private.allowed('farm',p_batch_kind,true) then
      raise exception 'Issuing feed requires edit access to the chosen batch.';
    end if;
  else raise exception 'Choose a feed movement.'; end if;
  v_key:=case when p_kind='expense' then null else lower(v_name) end;
  if p_kind='reorder' then
    if length(v_name) not between 2 and 80 or p_kg is null or p_kg not between 0 and 100000 or p_kg<>round(p_kg,3) then raise exception 'Enter a valid reorder level in kg.'; end if;
    update technestus_feed_private.stock set reorder_kg=p_kg where feed_key=v_key;
    if not found then raise exception 'Choose a feed already in inventory.'; end if;
    return true;
  end if;
  if p_id is null or p_day is null or p_day not between date '2000-01-01' and (clock_timestamp() at time zone 'Africa/Nairobi')::date
    or length(v_detail)>200 or p_kg is null
    or (p_kind='expense' and (p_kg<>0 or length(v_detail)<2))
    or (p_kind<>'expense' and (length(v_name) not between 2 and 80 or p_kg not between .001 and 100000 or p_kg<>round(p_kg,3))) then
    raise exception 'Check the date, feed name and kilograms.';
  end if;
  if p_kind in ('receive','expense') and (p_cost is null or p_cost not between 0 and 100000000 or p_cost<>round(p_cost,2) or (p_kind='expense' and p_cost<=0)) then
    raise exception 'Enter a valid feed cost.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(738811,1);
  select * into v_prev from technestus_feed_private.moves where move_id=p_id;
  if found then
    if v_prev.actor=auth.uid() and v_prev.kind=p_kind and v_prev.day=p_day and (v_prev.feed_key is not distinct from v_key) and v_prev.kg=p_kg
      and v_prev.detail=v_detail and ((p_kind='issue' and v_prev.batch_kind=p_batch_kind and v_prev.batch_id=p_batch_id)
        or (p_kind in ('receive','expense') and v_prev.amount=p_cost)) then return true; end if;
    raise exception 'This entry already has a different saved version.';
  end if;
  if p_kind='expense' then
    v_amount:=p_cost; p_batch_kind:=null; p_batch_id:=null;
  elsif p_kind='receive' then
    insert into technestus_feed_private.stock(feed_key,feed_name,kg,value_ksh) values(v_key,v_name,p_kg,p_cost)
      on conflict(feed_key) do update set kg=stock.kg+excluded.kg,value_ksh=stock.value_ksh+excluded.value_ksh;
    v_amount:=p_cost;
    p_batch_kind:=null; p_batch_id:=null;
  else
    select coalesce(nullif(r.payload->>'batch',''),nullif(r.payload->>'batchId',''),r.record_id) into v_batch
      from public.app_records r where r.module=p_batch_kind and r.record_id=p_batch_id and not r.deleted and
        case when coalesce(r.payload->>'current',r.payload->>'quantity','') ~ '^[0-9]{1,16}(\.[0-9]+)?$'
          then coalesce(r.payload->>'current',r.payload->>'quantity')::numeric>0 else false end for share;
    if not found then raise exception 'Choose an active Brooding or Bird stock batch.'; end if;
    select * into v_stock from technestus_feed_private.stock where feed_key=v_key for update;
    if not found or p_kg>v_stock.kg then raise exception 'Not enough feed in stock.'; end if;
    v_amount:=case when p_kg=v_stock.kg then v_stock.value_ksh else round(v_stock.value_ksh*p_kg/v_stock.kg,2) end;
    update technestus_feed_private.stock set kg=kg-p_kg,value_ksh=value_ksh-v_amount where feed_key=v_key;
  end if;
  insert into technestus_feed_private.moves(move_id,feed_key,day,kind,kg,amount,batch_kind,batch_id,batch_label,detail,actor)
    values(p_id,v_key,p_day,p_kind,p_kg,v_amount,p_batch_kind,p_batch_id,v_batch,v_detail,auth.uid());
  return true;
end;
$$;

revoke all on function public.technestus_feeding_read() from public,anon,authenticated;
revoke all on function public.technestus_feeding_post(uuid,text,date,text,numeric,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.technestus_feeding_read() to authenticated;
grant execute on function public.technestus_feeding_post(uuid,text,date,text,numeric,numeric,text,text,text) to authenticated;
