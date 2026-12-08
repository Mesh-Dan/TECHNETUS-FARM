BEGIN;
CREATE TABLE public.technestus_outside_lots (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 supplier text NOT NULL CHECK(length(supplier) BETWEEN 1 AND 120),
 breed text NOT NULL CHECK(length(breed) BETWEEN 1 AND 100),
 born date NOT NULL, received date NOT NULL CHECK(received>=born),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 total_cost numeric(16,2) NOT NULL CHECK(total_cost>0),
 reference text NOT NULL CHECK(length(reference) BETWEEN 1 AND 120),
 actor uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(supplier,reference)
);
CREATE TABLE public.technestus_outside_allocations (
 booking bigint NOT NULL REFERENCES public.technestus_reservations(id),
 lot bigint NOT NULL REFERENCES public.technestus_outside_lots(id),
 quantity integer NOT NULL CHECK(quantity>0),
 cost numeric(16,2) NOT NULL CHECK(cost>0), PRIMARY KEY(booking,lot)
);
CREATE INDEX technestus_outside_alloc_by_lot ON public.technestus_outside_allocations(lot,booking);
CREATE TABLE public.technestus_batch_expense_links (
 expense text PRIMARY KEY, hatch text REFERENCES public.technestus_hatch_cost_basis(hatch_id),
 outside_lot bigint REFERENCES public.technestus_outside_lots(id), actor uuid NOT NULL REFERENCES auth.users(id),
 CHECK((hatch IS NULL)<>(outside_lot IS NULL))
);
ALTER TABLE public.technestus_outside_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technestus_outside_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technestus_batch_expense_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_outside_lots,public.technestus_outside_allocations,public.technestus_batch_expense_links FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.technestus_batch_trace_read() RETURNS jsonb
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
  'outside',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id::text,'supplier',l.supplier,'breed',l.breed,'born',l.born,'received',l.received,'count',l.quantity,'cost',l.total_cost,'reference',l.reference,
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

CREATE FUNCTION public.technestus_batch_expense_link(p_expense text,p_kind text,p_target text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e jsonb; actor uuid:=auth.uid(); locked date;
BEGIN
 IF actor IS NULL OR public.can_module('expenses',true) IS DISTINCT FROM true OR public.can_module('sales',false) IS DISTINCT FROM true OR public.can_module('hatches',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Accounting edit and Farm and Sales access are required'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('hatch','outside','remove') THEN RAISE EXCEPTION 'Choose an eligible expense and batch'; END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('technestus_month_end_cutoff',0));
 SELECT closed_through INTO locked FROM public.technestus_month_end_state WHERE singleton;
 SELECT payload INTO e FROM public.app_records WHERE module='expenses' AND record_id=p_expense AND NOT deleted FOR SHARE;
 IF e IS NULL OR coalesce(e->>'amount','') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' OR (e->>'amount')::numeric<=0 OR public.technestus_period_date(e->>'date') IS NULL THEN RAISE EXCEPTION 'Choose a dated positive expense already recorded in Accounting'; END IF;
 IF locked IS NOT NULL AND public.technestus_period_date(e->>'date')<=locked THEN RAISE EXCEPTION 'This expense is in a closed month'; END IF;
 IF p_kind='remove' THEN DELETE FROM public.technestus_batch_expense_links WHERE expense=p_expense;
 ELSE
   INSERT INTO public.technestus_batch_expense_links(expense,hatch,outside_lot,actor) VALUES(p_expense,
      CASE WHEN p_kind='hatch' THEN p_target END,CASE WHEN p_kind='outside' THEN p_target::bigint END,actor);
 END IF;
 INSERT INTO public.audit_log(actor,module,record_id,action,new_value)
  VALUES(actor,'batch_expenses',p_expense,CASE WHEN p_kind='remove' THEN 'unlink' ELSE 'link' END,jsonb_build_object('type',p_kind,'batch',p_target));
 RETURN true;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'That expense is already linked to a batch';
END;
$$;

CREATE FUNCTION public.technestus_outside_lot_add(p_supplier text,p_breed text,p_born date,p_received date,p_quantity integer,p_total numeric,p_ref text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k bigint; actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR public.can_module('birds',true) IS DISTINCT FROM true OR public.can_module('sales',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Farm and Sales edit access are required'; END IF;
 IF p_born IS NULL OR p_received IS NULL OR p_received> (now() AT TIME ZONE 'Africa/Nairobi')::date OR p_born>p_received
  OR p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 1000000 OR p_total IS NULL OR p_total<0.01*p_quantity OR p_total>100000000 OR scale(p_total)>2
  OR length(btrim(coalesce(p_supplier,''))) NOT BETWEEN 1 AND 120 OR length(btrim(coalesce(p_breed,''))) NOT BETWEEN 1 AND 100 OR length(btrim(coalesce(p_ref,''))) NOT BETWEEN 1 AND 120
  THEN RAISE EXCEPTION 'Enter received chicks, total landed cost and the actual supplier and hatch dates'; END IF;
 INSERT INTO public.technestus_outside_lots(supplier,breed,born,received,quantity,total_cost,reference,actor)
 VALUES(btrim(p_supplier),btrim(p_breed),p_born,p_received,p_quantity,p_total,btrim(p_ref),actor) RETURNING id INTO k;
 INSERT INTO public.audit_log(actor,module,record_id,action,new_value)
 VALUES(actor,'outsourced_batches',k::text,'received',jsonb_build_object('quantity',p_quantity,'landedCost',p_total,'received',p_received));
 RETURN k::text;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'A lot already uses that supplier and receipt reference';
END;
$$;

CREATE FUNCTION public.technestus_outside_allocate(p_booking bigint,p_version integer,p_lots jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.technestus_reservations%ROWTYPE; lot public.technestus_outside_lots%ROWTYPE; rec jsonb; n integer;
  target integer; allocated integer:=0; taken bigint; landed numeric:=0; line_cost numeric; unit numeric; lock_id bigint;
  result jsonb; seen bigint[]:='{}'; sale_day date;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('sales',true) IS DISTINCT FROM true OR public.can_module('birds',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sales edit and Farm view access are required'; END IF;
 IF jsonb_typeof(p_lots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lots)>30 THEN RAISE EXCEPTION 'Choose up to 30 supplier lots'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_booking::text,0));
 SELECT * INTO b FROM public.technestus_reservations WHERE id=p_booking FOR UPDATE;
 IF b.id IS NULL OR b.stage<>'open' OR b.version IS DISTINCT FROM p_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
 target:=(b.payload->>'outside')::integer; sale_day:=(b.payload->>'date')::date;
 IF target<=0 AND jsonb_array_length(p_lots)>0 THEN RAISE EXCEPTION 'This reservation has no outsourced quantity'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technestus_outside_lots',0));
 DELETE FROM public.technestus_outside_allocations WHERE booking=b.id;
 FOR rec IN SELECT value FROM jsonb_array_elements(p_lots) LOOP
  IF coalesce(rec->>'lot','') !~ '^[1-9][0-9]{0,15}$' OR coalesce(rec->>'quantity','') !~ '^[1-9][0-9]{0,6}$' THEN RAISE EXCEPTION 'Enter a valid supplier lot and quantity'; END IF;
  lock_id:=(rec->>'lot')::bigint;n:=(rec->>'quantity')::integer;
  IF lock_id=ANY(seen) THEN RAISE EXCEPTION 'Use each supplier lot only once per order'; END IF;
  seen:=array_append(seen,lock_id);
  SELECT * INTO lot FROM public.technestus_outside_lots WHERE id=lock_id;
  IF lot.id IS NULL OR lot.received>sale_day THEN RAISE EXCEPTION 'Choose a supplier lot already received by the booked handover date'; END IF;
  SELECT coalesce(sum(a.quantity),0) INTO taken FROM public.technestus_outside_allocations a JOIN public.technestus_reservations r ON r.id=a.booking WHERE a.lot=lot.id AND r.stage IN ('open','closed');
  IF taken+n>lot.quantity THEN RAISE EXCEPTION 'Not enough free birds in a selected supplier lot'; END IF;
  IF EXISTS (SELECT 1 FROM public.technestus_customer_quotes q WHERE q.reservation_id=b.id AND q.stage='accepted' AND
      (lower(btrim(lot.breed)) IS DISTINCT FROM lower(btrim(q.request->>'product'))
       OR (sale_day-lot.born) NOT BETWEEN (q.request->>'minAge')::integer AND (q.request->>'maxAge')::integer))
    THEN RAISE EXCEPTION 'The supplier lot does not match the breed or age accepted by the customer'; END IF;
  line_cost:=round(lot.total_cost*n/lot.quantity,2);
  INSERT INTO public.technestus_outside_allocations(booking,lot,quantity,cost) VALUES(b.id,lot.id,n,line_cost);
  allocated:=allocated+n;landed:=landed+line_cost;
 END LOOP;
 IF allocated<>target AND allocated<>0 THEN RAISE EXCEPTION 'The assigned supplier quantities must match the outsourced amount'; END IF;
 unit:=CASE WHEN allocated>0 THEN trunc(landed/allocated,2) ELSE 0 END;
 UPDATE public.technestus_reservations SET payload=payload||jsonb_build_object('outConfirmed',allocated>0,'outPrice',unit,'outTransport',0,'outOther',landed-unit*allocated),
  version=version+1,updated_by=auth.uid(),updated_at=now() WHERE id=b.id;
 INSERT INTO public.audit_log(actor,module,record_id,action,new_value)
 VALUES(auth.uid(),'reservations',b.id::text,'allocate_supplier_lots',jsonb_build_object('quantity',allocated,'cost',landed,'lots',p_lots));
 RETURN jsonb_build_object('status','ok','cost',landed,'allocated',allocated);
END;
$$;

CREATE FUNCTION public.technestus_outside_check_close() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE need integer; n integer; amount numeric;
BEGIN
 IF NEW.stage<>'closed' OR OLD.stage='closed' THEN RETURN NEW; END IF;
 need:=coalesce((NEW.payload->>'outside')::integer,0);
 SELECT coalesce(sum(quantity),0),coalesce(sum(cost),0) INTO n,amount
 FROM public.technestus_outside_allocations WHERE booking=NEW.id;
 IF n<>need THEN RAISE EXCEPTION 'Link received supplier batch quantities to this reservation before completing pickup'; END IF;
 IF EXISTS(SELECT 1 FROM public.technestus_outside_allocations a JOIN public.technestus_outside_lots l ON l.id=a.lot
 WHERE a.booking=NEW.id AND l.received>NEW.pickup_date) THEN RAISE EXCEPTION 'Supplier stock was not yet received on the actual sale date'; END IF;
 IF need>0 AND round((NEW.payload->'posted'->>'outCost')::numeric,2) IS DISTINCT FROM amount THEN
   RAISE EXCEPTION 'Supplier lot cost changed. Reapply the linked supplier allocation before pickup';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER technestus_outside_check_close BEFORE UPDATE ON public.technestus_reservations FOR EACH ROW EXECUTE FUNCTION public.technestus_outside_check_close();

CREATE FUNCTION public.technestus_farm_batch_quick_sale(p_id bigint,p_stock text,p_date date,p_quantity integer,p_price numeric,p_customer text,p_paid numeric,p_method text,p_delivery_cost numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bird jsonb; b public.technestus_reservations%ROWTYPE; details jsonb; r jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',true) IS DISTINCT FROM true OR public.can_module('sales',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Farm and Sales edit access are required'; END IF;
 IF p_id IS NULL OR p_id NOT BETWEEN 1 AND 9007199254740991 OR p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 1000000 OR p_date IS NULL
 OR p_price IS NULL OR p_price<=0 OR p_paid IS NULL OR p_paid<0 OR p_paid>p_price*p_quantity
 OR p_delivery_cost IS NULL OR p_delivery_cost<0 OR length(btrim(coalesce(p_customer,''))) NOT BETWEEN 1 AND 120
 OR coalesce(p_method,'') NOT IN ('cash','mpesa','bank') THEN RAISE EXCEPTION 'Review sale quantities, amounts and payment'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_id::text,0));
 SELECT * INTO b FROM public.technestus_reservations WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
   IF b.stage='closed' AND b.pickup_date=p_date AND b.payload->>'stock'=p_stock AND (b.payload->>'quantity')::integer=p_quantity
    AND (b.payload->>'price')::numeric=p_price AND b.payload->>'customer'=btrim(p_customer)
    AND coalesce((b.payload->>'pickupCash')::numeric,0)=p_paid AND coalesce((b.payload->>'selling')::numeric,0)=p_delivery_cost
    AND (p_paid=0 OR b.payload->>'paymentMethod'=p_method) AND coalesce((b.payload->>'outside')::integer,0)=0
   THEN RETURN jsonb_build_object('status','ok','saleId',b.sale_id); END IF;
   RETURN jsonb_build_object('status','conflict');
 END IF;
 SELECT payload INTO bird FROM public.app_records WHERE module='birds' AND record_id=p_stock AND NOT deleted;
 IF bird IS NULL OR NOT bird ? 'chainHatchId' OR coalesce(bird->>'hatchDate','')='' OR p_date<(bird->>'hatchDate')::date
 OR p_date<(SELECT moved_on FROM public.technestus_batch_movements WHERE id::text=p_stock)
 THEN RAISE EXCEPTION 'Choose a linked Bird Stock batch and a sale date after its recorded transfer'; END IF;
 PERFORM public.technestus_quote_check_stock(p_stock,p_quantity,bird->>'breed',p_date,0,100000,NULL);
 details:=jsonb_build_object('customer',btrim(p_customer),'date',p_date,'stock',p_stock,'quantity',p_quantity,'outside',0,
  'price',p_price,'pickupCash',0,'deposit',0,'target',NULL,'eggs',0,'eggPrice',0,'expectedRate',0,'hatchCosts',0,'hatchTransport',0,
  'outPrice',0,'outTransport',0,'outOther',0,'selling',p_delivery_cost,'hatched',NULL,'saleable',NULL,
  'confirmCosts',true,'outConfirmed',false,'expenses','[]'::jsonb);
 r:=public.technestus_reservation_change('create',p_id,NULL,details,NULL);
 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Could not create the traced sale'; END IF;
 r:=public.technestus_reservation_change('close',p_id,(r->>'version')::integer,jsonb_build_object('pickupCash',p_paid,'paymentMethod',p_method),p_date);
 IF r->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Could not complete the traced sale'; END IF;
 RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.technestus_batch_trace_read(),public.technestus_batch_expense_link(text,text,text),
 public.technestus_outside_lot_add(text,text,date,date,integer,numeric,text),public.technestus_outside_allocate(bigint,integer,jsonb),
 public.technestus_outside_check_close(),public.technestus_farm_batch_quick_sale(bigint,text,date,integer,numeric,text,numeric,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_batch_trace_read(),public.technestus_batch_expense_link(text,text,text),
 public.technestus_outside_lot_add(text,text,date,date,integer,numeric,text),public.technestus_outside_allocate(bigint,integer,jsonb),
 public.technestus_farm_batch_quick_sale(bigint,text,date,integer,numeric,text,numeric,text,numeric) TO authenticated;
COMMIT;
