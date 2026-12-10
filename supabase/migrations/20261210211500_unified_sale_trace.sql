-- New postings only. Historical sales are not edited or re-posted.
begin;
create schema technestus_sale_trace_private;
revoke all on schema technestus_sale_trace_private from public, anon, authenticated;
create table technestus_sale_trace_private.direct_sales(
 id bigint primary key, request jsonb not null, actor uuid not null
);
alter table technestus_sale_trace_private.direct_sales enable row level security;
revoke all on technestus_sale_trace_private.direct_sales from public, anon, authenticated;

create function technestus_sale_trace_private.stamp_sale() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare b public.technestus_reservations%rowtype; stock jsonb; sources jsonb:='[]'; lots jsonb;
 own int; outside_n int; source_n int; born date; direct boolean;
begin
 if new.module<>'sales' then return new; end if;
 if tg_op='UPDATE' then
   if (new.payload ? 'saleSources' or new.payload ? 'saleChannel' or new.payload ? 'saleRef')
      and ((new.payload->'saleSources',new.payload->'saleChannel',new.payload->'saleRef')
      is distinct from (old.payload->'saleSources',old.payload->'saleChannel',old.payload->'saleRef')) then
      raise exception 'Sale links: A posted sale source cannot be reassigned.';
   end if;
   return new;
 end if;
 if new.deleted then return new; end if;
 if coalesce(new.payload->>'reservation_id','')<>new.record_id or new.record_id !~ '^[1-9][0-9]{0,15}$' then
   raise exception 'Sale links: Use Record direct sale or finish pickup on the existing reservation. Unlinked sales are not accepted.';
 end if;
 select * into b from public.technestus_reservations where id=new.record_id::bigint and sale_id=new.record_id and stage='closed';
 if not found or b.pickup_date is null then raise exception 'Sale links: This sale has no completed handover.'; end if;
 direct:=exists(select 1 from technestus_sale_trace_private.direct_sales d where d.id=b.id);
 outside_n:=(b.payload->>'outside')::int;
 own:=(b.payload->>'quantity')::int-outside_n;
 if own>0 then
   select payload into stock from public.app_records where module='birds' and record_id=b.payload->>'stock' and not deleted;
   if not found or coalesce(new.payload->>'farmStockId','')<>b.payload->>'stock' then
     raise exception 'Sale links: Choose a valid Bird Stock batch before selling.';
   end if;
   born:=public.technestus_period_date(stock->>'hatchDate');
   if born>b.pickup_date or exists(select 1 from public.technestus_batch_movements m
      where m.id::text=b.payload->>'stock' and m.to_module='birds' and m.moved_on>b.pickup_date) then
     raise exception 'Sale links: Farm stock was not yet available on that sale date.';
   end if;
   sources:=jsonb_build_array(jsonb_build_object('kind','farm','id',b.payload->>'stock',
      'batch',coalesce(nullif(stock->>'batch',''),'Bird Stock #'||(b.payload->>'stock')),
      'hatchId',stock->>'chainHatchId','breed',stock->>'breed','born',born,
      'ageDays',b.pickup_date-born,'quantity',own,'cost',new.payload->'farmBirdCost'));
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('kind','supplier','id',l.id::text,
   'batch',coalesce(nullif(l.batch_number,''),l.reference,'Supplier lot #'||l.id::text),
   'breed',l.breed,'born',l.born,'ageDays',b.pickup_date-l.born,'quantity',a.quantity,'cost',a.cost)
   order by l.id),'[]'::jsonb),coalesce(sum(a.quantity),0)::int into lots,source_n
 from public.technestus_outside_allocations a join public.technestus_outside_lots l on l.id=a.lot where a.booking=b.id;
 if source_n<>outside_n or own+source_n<>(new.payload->>'quantity')::int or own+source_n<=0 then
    raise exception 'Sale links: Every bird sold must be assigned to its actual batch.';
 end if;
 new.payload:=new.payload||jsonb_build_object('saleRef','SALE-'||new.record_id,
  'saleChannel',case when direct then 'direct' else 'reservation' end,'saleSources',sources||lots);
 if direct then new.payload:=jsonb_set(new.payload,'{item}',to_jsonb('Direct chick sale '||new.record_id),true); end if;
 return new;
end $$;
revoke all on function technestus_sale_trace_private.stamp_sale() from public, anon, authenticated;
create trigger zz_technestus_stamp_sale before insert or update on public.app_records for each row execute function technestus_sale_trace_private.stamp_sale();

create function public.technestus_direct_sale_lots() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if auth.uid() is null or public.can_module('sales',false) is not true or public.can_module('sales',true) is not true or public.can_module('birds',false) is not true then
    raise exception 'Sales edit and Farm view access are required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',l.id::text,'batch',coalesce(nullif(l.batch_number,''),l.reference),
       'breed',l.breed,'received',l.received,'available',l.quantity-a.used) order by l.received desc,l.id desc)
     from public.technestus_outside_lots l cross join lateral
       (select coalesce(sum(a.quantity),0) used from public.technestus_outside_allocations a
        join public.technestus_reservations b on b.id=a.booking and b.stage in ('open','closed') where a.lot=l.id) a
     where l.quantity>a.used),'[]');
end $$;

create function public.technestus_record_direct_sale(p_id bigint,p_stock text,p_stock_qty integer,p_lots jsonb,
 p_date date,p_price numeric,p_customer text,p_paid numeric,p_method text,p_delivery_cost numeric,p_invoice text default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare who uuid:=auth.uid(); b public.technestus_reservations%rowtype; old_request jsonb; req jsonb; details jsonb; result jsonb;
 bird jsonb; lot record; n bigint:=0; qty integer; next_ver int; price_arg numeric; method_arg text;
begin
 if who is null or public.can_module('sales',false) is not true or public.can_module('sales',true) is not true
    or public.can_module('birds',false) is not true then raise exception 'Sales edit and Farm view access are required'; end if;
 if p_id is null or p_id not between 1 and 9007199254740991 or p_stock_qty is null or p_stock_qty not between 0 and 1000000
    or p_date is null or p_date>(now() at time zone 'Africa/Nairobi')::date or p_date<date '2000-01-01'
    or p_price is null or p_price<=0 or p_price>=1000000000 or scale(p_price)>2 or
    p_paid is null or p_paid<0 or p_paid>=1000000000 or scale(p_paid)>2 or
    p_delivery_cost is null or p_delivery_cost<0 or p_delivery_cost>=1000000000 or scale(p_delivery_cost)>2 or
    length(btrim(coalesce(p_customer,''))) not between 1 and 120 or coalesce(p_method,'') not in ('cash','mpesa','bank') or length(coalesce(p_invoice,''))>120 then
    raise exception 'Review the sale date, customer, price and payment.'; end if;
 if jsonb_typeof(p_lots) is distinct from 'array' or jsonb_array_length(p_lots)>10 then
    raise exception 'Choose up to ten received supplier batches.'; end if;
 if (p_stock_qty=0 and nullif(p_stock,'') is not null) or
    (p_stock_qty>0 and (coalesce(p_stock,'') !~ '^[1-9][0-9]{0,15}$' or public.can_module('birds',true) is not true)) then
    raise exception 'Choose a Bird Stock batch and quantity. Farm edit is required for farm birds.'; end if;
 for lot in select value from jsonb_array_elements(p_lots) loop
    if jsonb_typeof(lot.value) is distinct from 'object' or coalesce(lot.value->>'lot','') !~ '^[1-9][0-9]{0,15}$'
       or coalesce(lot.value->>'quantity','') !~ '^[1-9][0-9]{0,6}$' then raise exception 'Enter an actual supplier batch and whole quantity.'; end if;
    n:=n+(lot.value->>'quantity')::int;
 end loop;
 if n+p_stock_qty not between 1 and 1000000 or p_paid>p_price*(n+p_stock_qty) then
    raise exception 'Enter at least one bird and cash received no higher than the sale total.'; end if;
 qty:=(n+p_stock_qty)::int;
 req:=jsonb_build_object('stock',nullif(p_stock,''),'stockQty',p_stock_qty,'lots',p_lots,'date',p_date,
   'price',p_price,'customer',btrim(p_customer),'paid',p_paid,'method',p_method,'selling',p_delivery_cost,'invoice',nullif(btrim(p_invoice),''));
 perform pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_id::text,0));
 select request into old_request from technestus_sale_trace_private.direct_sales where id=p_id;
 select * into b from public.technestus_reservations where id=p_id for update;
 if found then
    if old_request is not distinct from req and b.stage='closed' then
      return jsonb_build_object('status','ok','saleId',b.sale_id);
    end if;
    return jsonb_build_object('status','conflict');
 end if;
 if p_stock_qty>0 then
   select payload into bird from public.app_records where module='birds' and record_id=p_stock and not deleted;
   if not found or coalesce(bird->>'unitCost','') !~ '^[0-9]{1,9}(\.[0-9]{1,6})?$' or
      (not (bird ? 'chainMovementId') and (bird->>'unitCost')::numeric<=0) then
      raise exception 'Record the batch unit cost in Bird Stock before selling.'; end if;
   perform public.technestus_quote_check_stock(p_stock,p_stock_qty,bird->>'breed',p_date,0,100000,null);
 end if;
 insert into technestus_sale_trace_private.direct_sales values (p_id,req,who);
 details:=jsonb_build_object('customer',btrim(p_customer),'date',p_date,'stock',nullif(p_stock,''),'quantity',qty,'outside',n,
   'price',p_price,'pickupCash',0,'deposit',0,'target',null,'eggs',0,'eggPrice',0,'expectedRate',0,'hatchCosts',0,'hatchTransport',0,
   'outPrice',0,'outTransport',0,'outOther',0,'selling',p_delivery_cost,'hatched',null,'saleable',null,
   'confirmCosts',true,'outConfirmed',false,'expenses','[]'::jsonb);
 result:=public.technestus_reservation_change('create',p_id,null,details,null);
 if result->>'status' is distinct from 'ok' then raise exception 'Could not prepare the direct sale. Nothing was posted.'; end if;
 next_ver:=(result->>'version')::int;
 if n>0 then
   result:=public.technestus_outside_allocate(p_id,next_ver,p_lots);
   if result->>'status' is distinct from 'ok' then raise exception 'Could not link the supplier batches. Nothing was posted.'; end if;
   select version into next_ver from public.technestus_reservations where id=p_id;
 end if;
 result:=public.technestus_reservation_change('close',p_id,next_ver,jsonb_build_object('pickupCash',p_paid,'paymentMethod',p_method,'invoice',nullif(btrim(p_invoice),'')),p_date);
 if result->>'status' is distinct from 'ok' then raise exception 'Could not complete the direct sale. Nothing was posted.'; end if;
 return result;
end $$;
revoke all on function public.technestus_record_direct_sale(bigint,text,integer,jsonb,date,numeric,text,numeric,text,numeric,text),
 public.technestus_direct_sale_lots() from public, anon;
grant execute on function public.technestus_record_direct_sale(bigint,text,integer,jsonb,date,numeric,text,numeric,text,numeric,text),
 public.technestus_direct_sale_lots() to authenticated;

-- Keep the established pickup, payment and month-end logic. Direct sales from opening
-- stock use the documented unit cost, not fabricated hatch figures.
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
  invoice_number text; invoice_details jsonb;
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
    invoice_number:=nullif(btrim(p_details->>'invoice'),'');
    if invoice_number is not null then
      select payload into invoice_details from public.app_records where module='invoices' and not deleted
        and payload->>'number'=invoice_number and lower(btrim(payload->>'customer'))=lower(btrim(p->>'customer'));
      if invoice_details is null or (invoice_details->>'quantity')::numeric is distinct from units::numeric
        or (invoice_details->>'amount')::numeric is distinct from total then
        raise exception 'Sale links: The invoice must match the customer, bird quantity and sale total.';
      end if;
    end if;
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
      if bird.payload ? 'chainMovementId' or exists(
         select 1 from technestus_sale_trace_private.direct_sales d where d.id=p_id
      ) then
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
      'total',total,'cogs',own_cost+supplier_cost,'paid',paid,'balance',total-paid,'invoice',coalesce(invoice_number,''),
      'farmStockId',stock_key,'farmChicksSold',own,'farmBirdCost',own_cost,
      'farmHatchId',bird.payload->>'chainHatchId','directOrderExpenses',overhead,'directOrderProfit',direct_margin,'collectionMethod',payment_method);
    summary:=jsonb_build_object('own',own,'ownCost',own_cost,'outCost',supplier_cost,'selling',overhead,
      'total',own_cost+supplier_cost+overhead,'revenue',total,'profit',direct_margin,'percentage',round(direct_margin/total*100,2),'cash',paid);
    p:=p || jsonb_build_object('pickupCash',paid,'posted',summary,'paymentMethod',payment_method);
    next_version:=booking.version+1;
    update public.technestus_reservations set stage='closed',pickup_date=p_pickup,sale_id=sale_key,payload=p,
      version=next_version,updated_by=actor,updated_at=now() where id=p_id;
    insert into public.app_records(module,record_id,payload,deleted,version,updated_by) values('sales',sale_key,sale,false,1,actor) returning payload into sale;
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
commit;
