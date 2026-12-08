BEGIN;

CREATE TABLE public.technestus_customer_quotes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
 expires_at timestamptz NOT NULL,
 stage text NOT NULL DEFAULT 'invited' CHECK(stage IN('invited','requested','quoted','accepted','withdrawn')),
 options jsonb NOT NULL CHECK(jsonb_typeof(options)='array'),
 request jsonb, offer jsonb,
 stock_id text, own_qty integer NOT NULL DEFAULT 0, hold_until timestamptz,
 quoted_by uuid REFERENCES auth.users(id), reservation_id bigint UNIQUE REFERENCES public.technestus_reservations(id),
 revision integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.technestus_customer_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_customer_quotes FROM PUBLIC,anon,authenticated;
CREATE INDEX technestus_customer_quote_holds ON public.technestus_customer_quotes(stock_id,hold_until) WHERE stage='quoted';

CREATE FUNCTION public.technestus_quote_check_stock(p_stock text,p_qty integer,p_product text,p_date date,
 p_min integer,p_max integer,p_quote bigint,p_reservation bigint DEFAULT NULL,p_force boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bird jsonb; held bigint; booked bigint; age integer;
BEGIN
 IF p_qty<=0 THEN RETURN; END IF;
 IF p_stock IS NULL OR p_stock !~ '^[1-9][0-9]{0,15}$' THEN RAISE EXCEPTION 'Choose a recorded Bird Stock batch'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('quote_stock:'||p_stock,0));
 SELECT coalesce(sum(own_qty),0) INTO held FROM public.technestus_customer_quotes
  WHERE stage='quoted' AND stock_id=p_stock AND hold_until>now() AND expires_at>now() AND id IS DISTINCT FROM p_quote;
 IF NOT p_force AND held=0 THEN RETURN; END IF;
 SELECT payload INTO bird FROM public.app_records WHERE module='birds' AND record_id=p_stock AND NOT deleted FOR UPDATE;
 IF bird IS NULL OR COALESCE(bird->>'quantity','') !~ '^[0-9]{1,7}$' THEN RAISE EXCEPTION 'The stock batch is unavailable'; END IF;
 IF p_force THEN
   IF lower(btrim(coalesce(bird->>'breed',''))) IS DISTINCT FROM lower(btrim(p_product))
      OR coalesce(bird->>'hatchDate','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' THEN
     RAISE EXCEPTION 'The batch needs the requested breed and a valid hatch date';
   END IF;
   age:=p_date-(bird->>'hatchDate')::date;
   IF age NOT BETWEEN p_min AND p_max THEN RAISE EXCEPTION 'The assigned flock will not match the requested age on that date'; END IF;
 END IF;
 SELECT coalesce(sum((r.payload->>'quantity')::integer-(r.payload->>'outside')::integer),0) INTO booked
 FROM public.technestus_reservations r WHERE r.stage='open' AND r.payload->>'stock'=p_stock AND r.id IS DISTINCT FROM p_reservation;
 IF (bird->>'quantity')::bigint-booked-held<p_qty THEN
   RAISE EXCEPTION 'Not enough unreserved chicks; change the batch, date or outsourcing';
 END IF;
END;
$$;
CREATE FUNCTION public.technestus_quote_keep_holds() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE qty integer; linked public.technestus_customer_quotes%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' AND NEW.stage='open' THEN
   SELECT * INTO linked FROM public.technestus_customer_quotes WHERE reservation_id=NEW.id AND stage='accepted';
   IF FOUND AND (OLD.payload->>'quantity',OLD.payload->>'price',OLD.payload->>'date',OLD.payload->>'customer')
     IS DISTINCT FROM (NEW.payload->>'quantity',NEW.payload->>'price',NEW.payload->>'date',NEW.payload->>'customer') THEN
     RAISE EXCEPTION 'Customer accepted these terms. Arrange a new quotation before changing price, date or quantity.';
   END IF;
 END IF;
 IF NEW.stage='open' AND coalesce(NEW.payload->>'stock','')<>'' THEN
   IF TG_OP='UPDATE' AND (OLD.payload->>'stock',OLD.payload->>'quantity',OLD.payload->>'outside',OLD.stage)
      IS NOT DISTINCT FROM (NEW.payload->>'stock',NEW.payload->>'quantity',NEW.payload->>'outside',NEW.stage) THEN RETURN NEW; END IF;
   qty:=(NEW.payload->>'quantity')::integer-(NEW.payload->>'outside')::integer;
   IF linked.id IS NULL THEN
     PERFORM public.technestus_quote_check_stock(NEW.payload->>'stock',qty,NULL,NULL,NULL,NULL,NULL,NEW.id,false);
   ELSE
     PERFORM public.technestus_quote_check_stock(NEW.payload->>'stock',qty,linked.request->>'product',(linked.offer->>'date')::date,
       (linked.request->>'minAge')::integer,(linked.request->>'maxAge')::integer,linked.id,NEW.id,true);
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER technestus_quote_keep_holds BEFORE INSERT OR UPDATE ON public.technestus_reservations
FOR EACH ROW EXECUTE FUNCTION public.technestus_quote_keep_holds();

CREATE FUNCTION public.technestus_customer_quote_queue() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sales view required' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
 'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',q.id::text,'stage',q.stage,'request',q.request,'offer',q.offer-'outPrice',
  'stock',q.stock_id,'own',q.own_qty,'hold',q.hold_until,'revision',q.revision,'expires',q.expires_at,'booking',q.reservation_id::text)
  ORDER BY q.updated_at DESC) FROM (SELECT * FROM public.technestus_customer_quotes ORDER BY updated_at DESC LIMIT 200) q),'[]'::jsonb),
 'stock',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'label',payload->>'batch','breed',payload->>'breed',
   'born',payload->>'hatchDate','count',payload->>'quantity')) FROM public.app_records
   WHERE module='birds' AND NOT deleted AND public.can_module('birds',false)),'[]'::jsonb));
END;
$$;
CREATE FUNCTION public.technestus_customer_quote_staff(p_action text,p_id bigint DEFAULT NULL,p_revision integer DEFAULT NULL,p_data jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); q public.technestus_customer_quotes%ROWTYPE; secret text; opts jsonb; item jsonb;
 day date; units integer; outside integer; price numeric; outside_price numeric; stock text; city_note text;
 today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date; deadline timestamptz;
BEGIN
 IF actor IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true OR public.can_module('sales',true) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Sales edit required' USING ERRCODE='42501';
 END IF;
 IF p_data IS NULL OR jsonb_typeof(p_data)<>'object' OR length(p_data::text)>5000 THEN RAISE EXCEPTION 'Invalid quote details'; END IF;
 IF p_action='invite' THEN
   opts:=p_data->'products';
   IF jsonb_typeof(opts) IS DISTINCT FROM 'array' OR jsonb_array_length(opts) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Enter up to 12 products'; END IF;
   FOR item IN SELECT value FROM jsonb_array_elements(opts) LOOP
     IF jsonb_typeof(item)<>'string' OR length(btrim(item #>> '{}')) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Enter a product or breed name'; END IF;
   END LOOP;
   secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
   INSERT INTO public.technestus_customer_quotes(token_hash,expires_at,options)
   VALUES(sha256(convert_to(secret,'UTF8')),now()+interval '30 days',opts) RETURNING * INTO q;
   RETURN jsonb_build_object('ok',true,'id',q.id::text,'token',secret);
 END IF;
 SELECT * INTO q FROM public.technestus_customer_quotes WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR q.revision IS DISTINCT FROM p_revision OR q.stage='accepted' OR q.stage='withdrawn' OR q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'reason','This request changed or expired. Refresh the list.'); END IF;
 IF p_action='withdraw' THEN
   UPDATE public.technestus_customer_quotes SET stage='withdrawn',revision=revision+1,updated_at=now() WHERE id=q.id;
   RETURN jsonb_build_object('ok',true);
 END IF;
 IF p_action IS DISTINCT FROM 'quote' OR q.stage NOT IN ('requested','quoted') THEN RETURN jsonb_build_object('ok',false,'reason','Wait for the customer to submit a request.'); END IF;
 IF coalesce(p_data->>'date','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
   OR coalesce(p_data->>'price','') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$'
   OR coalesce(p_data->>'outside','') !~ '^[0-9]{1,6}$'
   OR coalesce(p_data->>'outPrice','0') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$'
   OR coalesce(p_data->>'method','') NOT IN ('pickup','delivery') THEN RAISE EXCEPTION 'Check the date, amounts and delivery method'; END IF;
 day:=(p_data->>'date')::date;price:=(p_data->>'price')::numeric;outside:=(p_data->>'outside')::integer;
 outside_price:=coalesce((p_data->>'outPrice')::numeric,0);units:=(q.request->>'quantity')::integer;
 city_note:=btrim(coalesce(p_data->>'instructions',''));
 IF day<today OR day>today+60 OR price<=0 OR outside>units OR length(city_note)>300
   OR (outside>0 AND (outside_price<=0 OR p_data->'supplierConfirmed' IS DISTINCT FROM 'true'::jsonb)) THEN
   RAISE EXCEPTION 'Check the quote. Confirm the outside supplier and enter its cost if outsourcing';
 END IF;
 stock:=nullif(p_data->>'stock','');
 IF units>outside THEN
   IF public.can_module('birds',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Farm view is required to allocate a batch'; END IF;
   PERFORM public.technestus_quote_check_stock(stock,units-outside,q.request->>'product',day,
     (q.request->>'minAge')::integer,(q.request->>'maxAge')::integer,q.id);
 ELSE stock:=NULL; END IF;
 deadline:=least(now()+interval '2 days',q.expires_at,(day+1)::timestamp AT TIME ZONE 'Africa/Nairobi');
 UPDATE public.technestus_customer_quotes SET stage='quoted',revision=revision+1,quoted_by=actor,
  stock_id=stock,own_qty=units-outside,hold_until=deadline,updated_at=now(),
  offer=jsonb_build_object('date',day,'price',price,'total',round(price*units,2),'method',p_data->>'method',
    'instructions',city_note,'outside',outside,'outPrice',outside_price,'inHand',coalesce(p_data->'inHand','false'::jsonb)='true'::jsonb)
 WHERE id=q.id;
 RETURN jsonb_build_object('ok',true);
END;
$$;

CREATE FUNCTION public.technestus_customer_quote_guest(p_token text,p_action text DEFAULT 'read',p_revision integer DEFAULT NULL,p_data jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.technestus_customer_quotes%ROWTYPE; name_value text; prod text; lo integer; hi integer; qty integer;
  ext integer; payload jsonb; booking bigint; order_view jsonb; live_expiry timestamptz;
  today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
BEGIN
 IF p_token IS NULL OR octet_length(p_token)<>64 OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 IF p_action IS NULL OR p_action NOT IN ('read','submit','accept') OR p_data IS NULL OR jsonb_typeof(p_data)<>'object' OR length(p_data::text)>1500 THEN RETURN NULL; END IF;
 SELECT * INTO q FROM public.technestus_customer_quotes
  WHERE token_hash=sha256(convert_to(p_token,'UTF8')) AND stage<>'withdrawn' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_action='submit' THEN
   IF q.stage<>'invited' OR q.revision IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('error','Request changed. Refresh first.'); END IF;
   name_value:=btrim(coalesce(p_data->>'customer','')); prod:=p_data->>'product';
   IF length(name_value) NOT BETWEEN 2 AND 100 OR NOT coalesce(q.options ? prod,false)
     OR coalesce(p_data->>'quantity','') !~ '^[1-9][0-9]{0,4}$'
     OR coalesce(p_data->>'minAge','') !~ '^[0-9]{1,3}$' OR coalesce(p_data->>'maxAge','') !~ '^[0-9]{1,3}$'
     OR coalesce(p_data->>'method','') NOT IN ('pickup','delivery') THEN RETURN jsonb_build_object('error','Choose an offered product, age, quantity and delivery method.'); END IF;
   lo:=(p_data->>'minAge')::integer;hi:=(p_data->>'maxAge')::integer;qty:=(p_data->>'quantity')::integer;
   IF lo>hi OR hi>365 THEN RETURN jsonb_build_object('error','Review the age range in days.'); END IF;
   UPDATE public.technestus_customer_quotes SET stage='requested',revision=revision+1,updated_at=now(),
     request=jsonb_build_object('customer',name_value,'product',prod,'quantity',qty,'minAge',lo,'maxAge',hi,'method',p_data->>'method')
   WHERE id=q.id RETURNING * INTO q;
 ELSIF p_action='accept' AND q.stage<>'accepted' THEN
   IF q.stage<>'quoted' OR q.revision IS DISTINCT FROM p_revision OR q.hold_until<=now() THEN RETURN jsonb_build_object('error','This quote changed or expired. Refresh or request an updated quotation.'); END IF;
   BEGIN
     PERFORM public.technestus_quote_check_stock(q.stock_id,q.own_qty,q.request->>'product',(q.offer->>'date')::date,
       (q.request->>'minAge')::integer,(q.request->>'maxAge')::integer,q.id);
   EXCEPTION WHEN raise_exception THEN RETURN jsonb_build_object('error','Stock changed. Contact Technestus to revise this quote.'); END;
   qty:=(q.request->>'quantity')::integer;ext:=(q.offer->>'outside')::integer;
   payload:=jsonb_build_object('customer',q.request->>'customer','date',q.offer->>'date','stock',coalesce(q.stock_id,''),
     'quantity',qty,'outside',ext,'price',(q.offer->>'price')::numeric,'pickupCash',0,'deposit',0,'target',NULL,
     'eggs',0,'eggPrice',0,'hatchCosts',0,'hatchTransport',0,'expectedRate',0,'selling',0,
     'hatched',NULL,'saleable',NULL,'confirmCosts',false,
     'outPrice',(q.offer->>'outPrice')::numeric,'outTransport',0,'outOther',0,'outConfirmed',q.offer->'inHand','expenses','[]'::jsonb);
   live_expiry:=greatest(q.expires_at,((q.offer->>'date')::date+14)::timestamp AT TIME ZONE 'Africa/Nairobi');
   UPDATE public.technestus_customer_quotes SET stage='accepted',revision=revision+1,expires_at=live_expiry,updated_at=now() WHERE id=q.id;
   LOOP
     booking:=1+(('x'||substr(replace(gen_random_uuid()::text,'-',''),1,13))::bit(52)::bigint);
     INSERT INTO public.technestus_reservations(id,stage,payload,created_by,updated_by)
       VALUES(booking,'open',payload,q.quoted_by,q.quoted_by) ON CONFLICT (id) DO NOTHING;
     EXIT WHEN FOUND;
   END LOOP;
   INSERT INTO public.audit_log(actor,module,record_id,action,old_value,new_value)
   VALUES(q.quoted_by,'reservations',booking::text,'customer_confirmed_quote',NULL,
     jsonb_build_object('source','customer_portal','quote',q.id::text,'booking',booking::text));
   INSERT INTO public.technestus_customer_portal_links(reservation_id,token_hash,issued_by,expires_at,pickup_note)
   VALUES(booking,q.token_hash,q.quoted_by,live_expiry,coalesce(q.offer->>'instructions',''));
   UPDATE public.technestus_customer_quotes SET reservation_id=booking WHERE id=q.id RETURNING * INTO q;
 END IF;
 IF q.stage='accepted' THEN
   order_view:=public.technestus_customer_order(p_token);
   IF order_view IS NULL THEN RETURN NULL; END IF;
 END IF;
 RETURN jsonb_build_object('status',q.stage,'revision',q.revision,'products',CASE WHEN q.stage='invited' THEN q.options ELSE '[]'::jsonb END,
   'request',q.request-'customer','quote',q.offer - ARRAY['outside','outPrice','inHand'],'holdUntil',q.hold_until,
   'expired',q.stage='quoted' AND q.hold_until<=now(),'order',order_view);
END;
$$;

REVOKE ALL ON FUNCTION public.technestus_quote_check_stock(text,integer,text,date,integer,integer,bigint,bigint,boolean),
 public.technestus_quote_keep_holds(),public.technestus_customer_quote_queue(),
 public.technestus_customer_quote_staff(text,bigint,integer,jsonb),public.technestus_customer_quote_guest(text,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_customer_quote_queue(),public.technestus_customer_quote_staff(text,bigint,integer,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_customer_quote_guest(text,text,integer,jsonb) TO authenticated,anon;
CREATE OR REPLACE FUNCTION public.technestus_hatch_order_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE out jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true
    OR public.can_module('hatches',false) IS DISTINCT FROM true
    OR public.can_module('brooding',false) IS DISTINCT FROM true
    OR public.can_module('birds',false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Farm and Sales view access required' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object(
    'today',(now() AT TIME ZONE 'Africa/Nairobi')::date,
    'asOf',now(),
    'stock',coalesce((
      SELECT jsonb_agg(jsonb_build_object('key',record_id,'label',payload->>'batch',
        'breed',payload->>'breed','born',payload->>'hatchDate','count',payload->>'quantity',
        'sourceHatch',payload->>'chainHatchId'))
      FROM public.app_records WHERE module='birds' AND NOT deleted
    ),'[]'::jsonb),
    'brooding',coalesce((
      SELECT jsonb_agg(jsonb_build_object('key',record_id,'label',payload->>'batch',
        'breed',payload->>'breed','born',payload->>'hatchDate','count',payload->>'current',
        'sourceHatch',payload->>'chainHatchId'))
      FROM public.app_records WHERE module='brooding' AND NOT deleted
    ),'[]'::jsonb),
    'hatches',coalesce((
      SELECT jsonb_agg(jsonb_build_object('key',record_id,'label',payload->>'batch',
        'breed',payload->>'breed','set',payload->>'setDate','due',payload->>'hatchDate',
        'actual',payload->>'actualHatchDate','hatched',payload->>'hatched','eggs',payload->>'eggsSet'))
      FROM public.app_records WHERE module='hatches' AND NOT deleted
    ),'[]'::jsonb),
    'bookings',coalesce((
      SELECT jsonb_agg(jsonb_build_object('key',id::text,'customer',payload->>'customer',
        'date',payload->>'date','count',payload->>'quantity','stock',payload->>'stock',
        'outside',payload->>'outside','outsideConfirmed',payload->'outConfirmed'))
      FROM public.technestus_reservations WHERE stage='open'
    ),'[]'::jsonb)||coalesce((
      SELECT jsonb_agg(jsonb_build_object('key','quote-'||q.id,'customer','Quote hold '||q.id,
        'date',q.offer->>'date','count',q.own_qty,'stock',q.stock_id,'outside',0,'outsideConfirmed',false,'quoteHold',true))
      FROM public.technestus_customer_quotes q
      WHERE q.stage='quoted' AND q.own_qty>0 AND q.hold_until>now() AND q.expires_at>now()
    ),'[]'::jsonb)
  ) INTO out;
  RETURN out;
END;
$$;
COMMIT;
