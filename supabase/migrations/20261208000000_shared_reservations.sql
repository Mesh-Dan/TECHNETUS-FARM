begin;

create table public.technestus_reservations (
  id bigint primary key check (id between 1 and 9007199254740991),
  stage text not null check (stage in ('open', 'closed', 'cancelled')),
  version integer not null default 1 check (version > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  pickup_date date,
  sale_id text unique,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((stage='closed') = (sale_id is not null and pickup_date is not null))
);

alter table public.technestus_reservations enable row level security;
revoke all on table public.technestus_reservations from public, anon, authenticated;

create index technestus_reservations_history_idx on public.technestus_reservations(stage,updated_at desc);

create function public.technestus_reservations_read()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not public.can_module('sales',false) then raise exception 'Not authorized'; end if;
  return jsonb_build_object(
    'bookings',coalesce((
        select jsonb_agg(
          r.payload || jsonb_build_object('id',r.id::text,'stage',r.stage,'version',r.version,
            'actualDate',r.pickup_date,'saleId',r.sale_id,'updatedAt',r.updated_at,
            'updatedBy',coalesce(nullif(p.full_name,''),p.role,'Former user'))
          order by r.updated_at desc)
        from (select * from public.technestus_reservations where stage='open'
              union all
              (select * from public.technestus_reservations where stage<>'open' order by updated_at desc limit 100)) r
        left join public.profiles p on p.id=r.updated_by
      ),'[]'::jsonb),
    'stock',coalesce((
        select jsonb_agg(jsonb_build_object('key',record_id,'label',coalesce(nullif(payload->>'batch',''),'Bird batch '||record_id),
          'breed',payload->>'breed','hatchDate',payload->>'hatchDate','quantity',(payload->>'quantity')::integer) order by payload->>'batch',record_id)
        from public.app_records where public.can_module('birds',false) and module='birds' and not deleted and (payload->>'quantity') ~ '^[0-9]{1,7}$'
      ),'[]'::jsonb)
  );
end;
$$;

create function public.technestus_reservation_change(
  p_action text,p_id bigint,p_version integer default null,p_details jsonb default null,p_pickup date default null
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  actor uuid:=auth.uid();
  booking public.technestus_reservations%rowtype;
  bird public.app_records%rowtype;
  p jsonb;
  bird_after jsonb;
  sale jsonb;
  summary jsonb;
  field text;
  units integer; bought integer; own integer; eggs integer; hatched integer; saleable integer;
  unit_price numeric; paid numeric; own_cost numeric:=0; supplier_cost numeric:=0; overhead numeric:=0;
  total numeric; direct_margin numeric; stock_key text; physical integer; sale_key text;
  state_after text; next_version integer; payment_method text;
  kenya_today date:=(now() at time zone 'Africa/Nairobi')::date;
begin
  if actor is null or not public.can_module('sales',false) or not public.can_module('sales',true)
    then raise exception 'Not authorized'; end if;
  if p_action is null or p_action not in ('create','edit','cancel','close') or p_id is null or p_id not between 1 and 9007199254740991
    then raise exception 'Invalid reservation request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_id::text,0));
  select * into booking from public.technestus_reservations where id=p_id for update;
  if p_action='create' then
    if booking.id is not null then
      if booking.payload=p_details then return jsonb_build_object('status','ok','version',booking.version); end if;
      return jsonb_build_object('status','conflict');
    end if;
  else
    if booking.id is null then return jsonb_build_object('status','conflict'); end if;
    if p_action='close' and booking.stage='closed' then
      return jsonb_build_object('status','ok','version',booking.version,'saleId',booking.sale_id);
    end if;
    if booking.stage<>'open' or booking.version is distinct from p_version then
      return jsonb_build_object('status','conflict');
    end if;
  end if;
  p:=case when p_action in ('create','edit') then p_details else booking.payload end;
  if p is null or jsonb_typeof(p)<>'object' or length(p::text)>20000 then raise exception 'Invalid booking details'; end if;
  if p_action in ('create','edit') then
    if exists(select 1 from jsonb_object_keys(p) as k
         where k not in ('customer','date','stock','pickupCash','deposit','target','quantity','price','outside',
           'eggs','eggPrice','expectedRate','hatchCosts','hatchTransport','outPrice','outTransport','outOther',
           'selling','hatched','saleable','confirmCosts','outConfirmed','expenses'))
      then raise exception 'Unexpected reservation fields'; end if;
    if length(coalesce(btrim(p->>'customer'),'')) not between 1 and 120 or
       not coalesce((p->>'date') ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$',false) or
       to_char((p->>'date')::date,'YYYY-MM-DD')<>p->>'date' then raise exception 'Enter a customer and pickup date'; end if;
  end if;
  foreach field in array array['quantity','outside','eggs'] loop
    if jsonb_typeof(p->field) is distinct from 'number' or not coalesce(p->>field ~ '^[0-9]{1,7}$',false)
      then raise exception 'Enter valid whole quantities'; end if;
  end loop;
  foreach field in array array['hatched','saleable'] loop
    if jsonb_typeof(p->field) is distinct from 'null' and
       (jsonb_typeof(p->field) is distinct from 'number' or not coalesce(p->>field ~ '^[0-9]{1,7}$',false))
       then raise exception 'Enter valid actual hatch quantities'; end if;
  end loop;
  foreach field in array array['price','pickupCash','eggPrice','hatchCosts','hatchTransport','expectedRate',
                                        'outPrice','outTransport','outOther','selling'] loop
    if jsonb_typeof(p->field) is distinct from 'number' or not coalesce(p->>field ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$',false)
      then raise exception 'Enter valid prices and expenses with at most two decimal places'; end if;
  end loop;
  if (p->>'expectedRate')::numeric>100 then raise exception 'Hatch rate cannot exceed 100 percent'; end if;
  if jsonb_typeof(p->'expenses') is distinct from 'array' or jsonb_array_length(p->'expenses')>30
    then raise exception 'Enter up to 30 expense lines'; end if;
  if exists(select 1 from jsonb_array_elements(p->'expenses') as x(v)
      where length(coalesce(btrim(v->>'name'),'')) not between 1 and 120 or
      jsonb_typeof(v->'amount') is distinct from 'number' or not coalesce(v->>'amount' ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$',false))
    then raise exception 'Enter valid expense descriptions and amounts'; end if;
  units:=(p->>'quantity')::integer; bought:=(p->>'outside')::integer; own:=units-bought;
  eggs:=(p->>'eggs')::integer; hatched:=(p->>'hatched')::integer; saleable:=(p->>'saleable')::integer;
  unit_price:=(p->>'price')::numeric; paid:=(p->>'pickupCash')::numeric;
  stock_key:=nullif(p->>'stock','');
  total:=round(units*unit_price,2);
  if units<1 or units>1000000 or own<0 or eggs>1000000 or unit_price<=0 or paid>total or
    (hatched is not null and (eggs=0 or hatched>eggs)) or
    (saleable is not null and (hatched is null or saleable>hatched))
    then raise exception 'Review the quantities, price, payment and hatch counts'; end if;
  if own>0 and (stock_key is null or stock_key !~ '^[1-9][0-9]{0,15}$')
    then raise exception 'Choose the farm bird batch supplying this booking'; end if;
  if p_action in ('create','edit') and own>0 and not public.can_module('birds',false)
    then raise exception 'Choosing a farm batch requires Farm View'; end if;
  if (p_action='create' or p_action='edit') and own>0 and not exists(
    select 1 from public.app_records where module='birds' and record_id=stock_key and not deleted)
    then raise exception 'The selected bird batch is not available'; end if;
  if p_action in ('create','edit') and (paid<>0 or coalesce((p->>'deposit')::numeric,0)<>0)
    then raise exception 'Record confirmed cash at pickup only; advance deposits are not posted by this workflow'; end if;
  if p_action='create' then
    insert into public.technestus_reservations(id,stage,payload,created_by,updated_by) values(p_id,'open',p,actor,actor);
    next_version:=1;
  elsif p_action='edit' then
    next_version:=booking.version+1;
    update public.technestus_reservations set payload=p,version=next_version,updated_by=actor,updated_at=now() where id=p_id;
  elsif p_action='cancel' then
    next_version:=booking.version+1;
    update public.technestus_reservations set stage='cancelled',version=next_version,updated_by=actor,updated_at=now() where id=p_id;
  else
    if p_pickup is null or p_pickup>kenya_today then raise exception 'Enter an actual pickup date no later than today'; end if;
    if jsonb_typeof(p_details->'pickupCash') is distinct from 'number'
      or not coalesce(p_details->>'pickupCash' ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$',false)
      then raise exception 'Enter the confirmed payment collected at pickup'; end if;
    paid:=(p_details->>'pickupCash')::numeric;
    payment_method:=case when paid=0 then 'unpaid' else p_details->>'paymentMethod' end;
    if payment_method is null or payment_method not in ('cash','mpesa','bank','unpaid') or (paid>0 and payment_method='unpaid')
      then raise exception 'Choose how the pickup payment was received'; end if;
    if paid>total then raise exception 'Cash collected cannot exceed the order value'; end if;
    if p->'confirmCosts' is distinct from 'true'::jsonb then raise exception 'Confirm the actual costs before closing'; end if;
    if bought>0 then
      if p->'outConfirmed' is distinct from 'true'::jsonb or (p->>'outPrice')::numeric<=0
        then raise exception 'Confirm that outsourced chicks are in hand and the actual purchase price is entered'; end if;
      supplier_cost:=round(bought*(p->>'outPrice')::numeric+(p->>'outTransport')::numeric+(p->>'outOther')::numeric,2);
    end if;
    if own>0 then
      if saleable is null or saleable<own then raise exception 'Enter the actual hatch result and enough saleable chicks'; end if;
      if not public.can_module('birds',true) then raise exception 'Pickup using farm birds requires Farm Edit as well as Sales Edit'; end if;
      own_cost:=round(own*(eggs*(p->>'eggPrice')::numeric+(p->>'hatchCosts')::numeric+(p->>'hatchTransport')::numeric)/saleable,2);
      select * into bird from public.app_records where module='birds' and record_id=stock_key for update;
      if bird.module is null or bird.deleted or not coalesce(bird.payload->>'quantity' ~ '^[0-9]{1,7}$',false)
        then raise exception 'The selected bird batch cannot be used'; end if;
      physical:=(bird.payload->>'quantity')::integer;
      if physical<own then raise exception 'Not enough farm birds are on hand. Update sourcing before closing'; end if;
      bird_after:=jsonb_set(bird.payload,'{quantity}',to_jsonb(physical-own));
    end if;
    select coalesce(sum((v->>'amount')::numeric),0)+(p->>'selling')::numeric into overhead from jsonb_array_elements(p->'expenses') as x(v);
    direct_margin:=round(total-own_cost-supplier_cost-overhead,2);
    sale_key:=p_id::text;
    if exists(select 1 from public.app_records where module='sales' and record_id=sale_key) then
      raise exception 'Sale number conflict. Nothing was posted; contact the ERP owner';
    end if;
    if own>0 then
      update public.app_records set payload=bird_after,version=bird.version+1,updated_at=now(),updated_by=actor where module='birds' and record_id=stock_key;
      insert into public.audit_log(actor,module,record_id,action,old_value,new_value) values(actor,'birds',stock_key,'update',bird.payload,bird_after);
    end if;
    sale:=jsonb_build_object('id',p_id,'reservation_id',p_id::text,'customer',p->>'customer','date',p_pickup,
      'item','Chick reservation '||p_id::text,'quantity',units,'unitPrice',unit_price,'unitCost',round((own_cost+supplier_cost)/units,6),
      'total',total,'cogs',own_cost+supplier_cost,'paid',paid,'balance',total-paid,'invoice','',
      'directOrderExpenses',overhead,'directOrderProfit',direct_margin,'collectionMethod',payment_method);
    summary:=jsonb_build_object('own',own,'ownCost',own_cost,'outCost',supplier_cost,'selling',overhead,
      'total',own_cost+supplier_cost+overhead,'revenue',total,'profit',direct_margin,'percentage',round(direct_margin/total*100,2),'cash',paid);
    p:=p || jsonb_build_object('pickupCash',paid,'posted',summary,'paymentMethod',payment_method);
    next_version:=booking.version+1;
    update public.technestus_reservations set stage='closed',pickup_date=p_pickup,sale_id=sale_key,payload=p,
      version=next_version,updated_by=actor,updated_at=now() where id=p_id;
    insert into public.app_records(module,record_id,payload,deleted,version,updated_by) values('sales',sale_key,sale,false,1,actor);
    insert into public.audit_log(actor,module,record_id,action,old_value,new_value) values(actor,'sales',sale_key,'create',null,sale);
  end if;
  state_after:=case when p_action='close' then 'closed' when p_action='cancel' then 'cancelled' else 'open' end;
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
    values(actor,'reservations',p_id::text,case when p_action='create' then 'create' else 'update' end,
    case when booking.id is not null then booking.payload||jsonb_build_object('stage',booking.stage) end,
    p||jsonb_build_object('stage',state_after));
  return jsonb_build_object('status','ok','version',next_version,'saleId',sale_key);
end;
$$;

-- A legacy Sales screen cannot edit/delete a posted reservation sale or create
-- a second sale for an already posted reservation outside the pickup transaction.
create function public.technestus_reservation_protect_sale()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if tg_op in ('UPDATE','DELETE') then
    if old.module='sales' and old.payload ? 'reservation_id' then raise exception 'Manage this posted sale from Reservations'; end if;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    if new.module='sales' and new.payload ? 'reservation_id'
      and (tg_op<>'INSERT' or new.record_id is distinct from new.payload->>'reservation_id' or not exists(
        select 1 from public.technestus_reservations where sale_id=new.record_id and stage='closed'))
      then raise exception 'Reservation sales can only be posted from pickup'; end if;
    return new;
  end if;
  return old;
end;
$$;

create trigger technestus_protect_reservation_sale before insert or update or delete on public.app_records
  for each row execute function public.technestus_reservation_protect_sale();

revoke all on function public.technestus_reservations_read() from public, anon, authenticated;
revoke all on function public.technestus_reservation_change(text,bigint,integer,jsonb,date) from public, anon, authenticated;
revoke all on function public.technestus_reservation_protect_sale() from public, anon, authenticated;
grant execute on function public.technestus_reservations_read(),public.technestus_reservation_change(text,bigint,integer,jsonb,date) to authenticated;
notify pgrst, 'reload schema';

commit;
