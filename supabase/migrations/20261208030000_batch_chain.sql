begin;

create table public.technestus_hatch_cost_basis (
  hatch_id text primary key,
  saleable integer not null check (saleable>0),
  egg_cost numeric(15,2) not null check (egg_cost>=0),
  other_cost numeric(15,2) not null check (other_cost>=0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.technestus_batch_movements (
  id bigint primary key check(id between 1 and 9007199254740991),
  from_module text not null check(from_module in('hatches','brooding')),
  from_id text not null,
  to_module text not null check(to_module in('brooding','birds')),
  hatch_id text not null references public.technestus_hatch_cost_basis(hatch_id),
  quantity integer not null check(quantity>0),
  value numeric(15,2) not null check(value>=0),
  moved_on date not null,
  destination text not null,
  actor uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check(from_module<>'brooding' or to_module='birds')
);
alter table public.technestus_hatch_cost_basis enable row level security;
alter table public.technestus_batch_movements enable row level security;
revoke all on public.technestus_hatch_cost_basis,public.technestus_batch_movements from public,anon,authenticated;
create index technestus_moves_source_idx on public.technestus_batch_movements(from_module,from_id);
create index technestus_moves_hatch_idx on public.technestus_batch_movements(hatch_id);

create function public.technestus_batch_chain_read()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not public.can_module('hatches',false) or not public.can_module('birds',false)
    or not public.can_module('brooding',false) then raise exception 'Not authorized'; end if;
  return jsonb_build_object('basis',coalesce((
    select jsonb_agg(jsonb_build_object('id',b.hatch_id,'saleable',b.saleable,'eggCost',b.egg_cost,
     'otherCost',b.other_cost,'moved',coalesce(q.qty,0),'valueMoved',coalesce(q.amount,0)))
    from public.technestus_hatch_cost_basis b
    left join (
     select from_id,sum(quantity) as qty,sum(value) as amount from public.technestus_batch_movements where from_module='hatches' group by from_id
    ) q on q.from_id=b.hatch_id
  ),'[]'::jsonb),'recent',coalesce((
    select jsonb_agg(to_jsonb(x) order by x.created_at desc)
    from (select id::text,from_module,from_id,to_module,hatch_id,quantity,value,moved_on,destination,created_at
    from public.technestus_batch_movements order by created_at desc limit 50) x
  ),'[]'::jsonb));
end;
$$;

create function public.technestus_move_chicks(
  p_id bigint,p_from text,p_source text,p_to text,p_quantity integer,p_date date,p_place text,
  p_saleable integer default null,p_egg_cost numeric default null,p_other_cost numeric default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  usr uuid:=auth.uid(); src public.app_records%rowtype; linked record;
  base public.technestus_hatch_cost_basis%rowtype; existing public.technestus_batch_movements%rowtype;
  available integer; already_qty bigint; already_cost numeric; whole_cost numeric; cost_out numeric; base_eggs numeric;
  start_on date; actual_hatch date; hatch_key text; location_name text; new_row jsonb; updated_src jsonb; metadata jsonb;
begin
  if usr is null or p_from is null or p_to is null or p_from not in('hatches','brooding') or p_to not in('brooding','birds')
    or (p_from='brooding' and p_to<>'birds') or not public.can_module(p_from,true) or not public.can_module(p_to,true)
    or not public.can_module(p_from,false) or not public.can_module(p_to,false) then raise exception 'Not authorized'; end if;
  location_name:=btrim(p_place);
  if p_id is null or p_id not between 1 and 9007199254740991 or p_source is null or p_source !~ '^[1-9][0-9]{0,15}$'
    or p_quantity is null or p_quantity not between 1 and 1000000 or p_date is null or p_date>(now() at time zone 'Africa/Nairobi')::date
    or location_name is null or length(location_name) not between 1 and 120 then
      raise exception 'Enter a valid movement date, quantity and destination';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_from||':'||p_source,0));
  select * into existing from public.technestus_batch_movements where id=p_id;
  if existing.id is not null then
    if (existing.from_module,existing.from_id,existing.to_module,existing.quantity,existing.moved_on,existing.destination)
       =(p_from,p_source,p_to,p_quantity,p_date,location_name) then
       return jsonb_build_object('status','ok','id',p_id::text,'cost',existing.value);
    end if;
    return jsonb_build_object('status','conflict');
  end if;
  select * into src from public.app_records where module=p_from and record_id=p_source and not deleted for update;
  if src.module is null then raise exception 'Source batch is no longer available'; end if;
  select coalesce(sum(quantity),0),coalesce(sum(value),0) into already_qty,already_cost
    from public.technestus_batch_movements where from_module=p_from and from_id=p_source;
  if p_from='hatches' then
    if coalesce(src.payload->>'actualHatchDate','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or coalesce(src.payload->>'hatched','') !~ '^[1-9][0-9]{0,6}$' then
      raise exception 'Record the actual hatch date and chick count before moving chicks';
    end if;
    actual_hatch:=(src.payload->>'actualHatchDate')::date;
    start_on:=actual_hatch;hatch_key:=p_source;
    select * into base from public.technestus_hatch_cost_basis where hatch_id=hatch_key;
    if base.hatch_id is null then
      if p_saleable is null or p_saleable<1 or p_saleable>(src.payload->>'hatched')::integer
        or p_other_cost is null or p_other_cost<0 or p_other_cost>100000000 or scale(p_other_cost)>2 then
        raise exception 'Enter the total saleable chicks and the whole setting’s other hatch costs';
      end if;
      if src.payload->>'eggBatchId' is not null and public.can_module('eggs',false) then
        select payload->>'unitCost' as unit_cost into linked from public.app_records
          where module='eggs' and record_id=src.payload->>'eggBatchId' and not deleted for share;
        if linked.unit_cost ~ '^[0-9]{1,9}(\.[0-9]{1,6})?$' and (linked.unit_cost)::numeric>0 and
          src.payload->>'eggsSet' ~ '^[1-9][0-9]{0,6}$' then
          base_eggs:=round((src.payload->>'eggsSet')::numeric*(linked.unit_cost)::numeric,2);
        end if;
      end if;
      base_eggs:=coalesce(base_eggs,p_egg_cost);
      if base_eggs is null or base_eggs<0 or base_eggs>100000000 or scale(base_eggs)>2
        then raise exception 'Enter a verified egg cost for this setting'; end if;
      insert into public.technestus_hatch_cost_basis(hatch_id,saleable,egg_cost,other_cost,created_by)
        values(hatch_key,p_saleable,base_eggs,p_other_cost,usr) returning * into base;
    end if;
    available:=base.saleable-already_qty;
    whole_cost:=base.egg_cost+base.other_cost;
  else
    hatch_key:=src.payload->>'chainHatchId';
    if not exists(select 1 from public.technestus_hatch_cost_basis where hatch_id=hatch_key)
      or coalesce(src.payload->>'hatchDate','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or coalesce(src.payload->>'current','') !~ '^[0-9]{1,7}$' then
      raise exception 'Move chicks into Brooding from a completed Hatchery setting first';
    end if;
    select * into existing from public.technestus_batch_movements
      where id::text=p_source and to_module='brooding' and hatch_id=hatch_key;
    if existing.id is null then raise exception 'This brooding batch has no recorded hatch transfer'; end if;
    actual_hatch:=(src.payload->>'hatchDate')::date;
    start_on:=existing.moved_on;
    available:=(src.payload->>'current')::integer;
    if available>existing.quantity-already_qty then
      raise exception 'Brooding count is above the original chicks remaining; correct the live count first';
    end if;
    if exists(select 1 from jsonb_each_text(src.payload) q(k,v)
        where k in('feedCost','medCost','otherCost') and (v is null or v !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$')) then
      raise exception 'Correct the cumulative brooding costs before moving chicks';
    end if;
    whole_cost:=existing.value+coalesce((src.payload->>'feedCost')::numeric,0)
      +coalesce((src.payload->>'medCost')::numeric,0)+coalesce((src.payload->>'otherCost')::numeric,0);
  end if;
  if p_date<start_on or exists(select 1 from public.technestus_batch_movements
      where from_module=p_from and from_id=p_source and moved_on>p_date) then
    raise exception 'Movement cannot be dated before the source batch or its previous move';
  end if;
  if available<p_quantity then raise exception 'Not enough saleable chicks remain in this batch'; end if;
  if whole_cost<already_cost then raise exception 'Recorded cost is below the cost already assigned to earlier moves'; end if;
  cost_out:=round((whole_cost-already_cost)*p_quantity/available,2);
  metadata:=jsonb_build_object('id',p_id,'batch',coalesce(nullif(src.payload->>'batch',''),'Hatch '||hatch_key),
   'breed',coalesce(src.payload->>'breed',''),'hatchDate',actual_hatch,'chainHatchId',hatch_key,
   'chainMovementId',p_id::text,'chainInitialCost',cost_out);
  if p_to='brooding' then
    new_row:=metadata||jsonb_build_object('startDate',p_date,'quantity',p_quantity,'current',p_quantity,
      'feedCost',0,'medCost',0,'otherCost',0,'location',location_name);
  else
    new_row:=metadata||jsonb_build_object('quantity',p_quantity,'unitCost',round(cost_out/p_quantity,6),'location',location_name);
  end if;
  insert into public.technestus_batch_movements(id,from_module,from_id,to_module,hatch_id,quantity,value,moved_on,destination,actor)
    values(p_id,p_from,p_source,p_to,hatch_key,p_quantity,cost_out,p_date,location_name,usr);
  if p_from='brooding' then
    updated_src:=jsonb_set(src.payload,'{current}',to_jsonb(available-p_quantity));
    update public.app_records set payload=updated_src,version=src.version+1,updated_by=usr,updated_at=now()
      where module=p_from and record_id=p_source;
    insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
      values(usr,p_from,p_source,'update',src.payload,updated_src);
  end if;
  insert into public.app_records(module,record_id,payload,deleted,version,updated_by)
    values(p_to,p_id::text,new_row,false,1,usr);
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
    values(usr,p_to,p_id::text,'create',null,new_row);
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
    values(usr,'batch_movements',p_id::text,'create',null,jsonb_build_object('from',p_from,'source',p_source,'to',p_to,
      'quantity',p_quantity,'cost',cost_out,'date',p_date,'hatchId',hatch_key,'destination',location_name));
  return jsonb_build_object('status','ok','id',p_id::text,'cost',cost_out);
exception when unique_violation then raise exception 'Movement ID already exists. Refresh and check the movement history before retrying';
end;
$$;

create function public.technestus_protect_batch_chain()
returns trigger language plpgsql security definer set search_path=''
as $$
declare original integer; transferred bigint;
begin
  if tg_op in('UPDATE','DELETE') then
    if old.module='hatches' and exists(select 1 from public.technestus_hatch_cost_basis where hatch_id=old.record_id) then
       if tg_op='DELETE' or new.deleted or (new.payload- 'notes') is distinct from (old.payload- 'notes') then
         raise exception 'A hatch with linked chick movements cannot be deleted or rewritten';
       end if;
    end if;
    if old.module in('brooding','birds') and old.payload ? 'chainMovementId' then
      if tg_op='DELETE' or new.deleted or new.module is distinct from old.module or new.record_id is distinct from old.record_id
        or (new.payload - array['current','feedCost','medCost','otherCost','location']) is distinct from
           (old.payload - array['current','feedCost','medCost','otherCost','location']) and old.module='brooding'
        or (new.payload - array['quantity','location']) is distinct from
           (old.payload - array['quantity','location']) and old.module='birds'
       then raise exception 'Linked batch identity and cost cannot be overwritten or deleted'; end if;
       select quantity into original from public.technestus_batch_movements where id::text=old.record_id;
       if old.module='brooding' then
         select coalesce(sum(quantity),0) into transferred from public.technestus_batch_movements
           where from_module='brooding' and from_id=old.record_id;
         if coalesce(new.payload->>'current','') !~ '^[0-9]{1,7}$' or (new.payload->>'current')::integer>original-transferred
          then raise exception 'Live brooding count is above the birds remaining from this movement'; end if;
       elsif coalesce(new.payload->>'quantity','') !~ '^[0-9]{1,7}$' or (new.payload->>'quantity')::integer>original then
         raise exception 'Bird stock count is above the original movement';
       end if;
    end if;
  end if;
  if tg_op in('INSERT','UPDATE') then
    if new.module in('brooding','birds') and new.payload ? 'chainMovementId' and not exists(
      select 1 from public.technestus_batch_movements where id::text=new.record_id and to_module=new.module
      and hatch_id=new.payload->>'chainHatchId' and id::text=new.payload->>'chainMovementId'
    ) then raise exception 'Linked batches must be created from a chick movement'; end if;
    return new;
  end if;
  return old;
end;
$$;
create trigger technestus_protect_batch_chain before insert or update or delete on public.app_records
  for each row execute function public.technestus_protect_batch_chain();

revoke all on function public.technestus_protect_batch_chain(),public.technestus_batch_chain_read(),
  public.technestus_move_chicks(bigint,text,text,text,integer,date,text,integer,numeric,numeric) from public,anon,authenticated;
grant execute on function public.technestus_batch_chain_read(),
  public.technestus_move_chicks(bigint,text,text,text,integer,date,text,integer,numeric,numeric) to authenticated;

-- Keep existing payments wrapper; update only its internal stock costing.
create or replace function public.technestus_reservation_change_without_deposits(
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
      if not public.can_module('birds',true) then raise exception 'Pickup using farm birds requires Farm Edit as well as Sales Edit'; end if;
      select * into bird from public.app_records where module='birds' and record_id=stock_key for update;
      if bird.module is null or bird.deleted or not coalesce(bird.payload->>'quantity' ~ '^[0-9]{1,7}$',false)
        then raise exception 'The selected bird batch cannot be used'; end if;
      if bird.payload ? 'chainMovementId' then
        if coalesce(bird.payload->>'unitCost','') !~ '^[0-9]{1,9}(\.[0-9]{1,6})?$' then
          raise exception 'This linked bird batch has no usable unit cost'; end if;
        own_cost:=round(own*(bird.payload->>'unitCost')::numeric,2);
      else
        if saleable is null or saleable<own then raise exception 'Enter the actual hatch result and enough saleable chicks'; end if;
        own_cost:=round(own*(eggs*(p->>'eggPrice')::numeric+(p->>'hatchCosts')::numeric+(p->>'hatchTransport')::numeric)/saleable,2);
      end if;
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
      'farmStockId',stock_key,'farmChicksSold',own,'farmBirdCost',own_cost,
      'farmHatchId',bird.payload->>'chainHatchId','directOrderExpenses',overhead,'directOrderProfit',direct_margin,'collectionMethod',payment_method);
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


notify pgrst, 'reload schema';
commit;
