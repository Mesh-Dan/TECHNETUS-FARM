BEGIN;
CREATE SCHEMA technestus_layers_private;
REVOKE ALL ON SCHEMA technestus_layers_private FROM PUBLIC,anon,authenticated;

-- Current records retain their original meanings. All newly linked events are append-only.
CREATE TABLE technestus_layers_private.requests(
 request_id uuid PRIMARY KEY, flock_id bigint NOT NULL REFERENCES public.technestus_layer_flocks(id),
 actor uuid NOT NULL REFERENCES auth.users(id), kind text NOT NULL CHECK(kind IN ('daily','sale','payment')),
 request jsonb NOT NULL, response jsonb NOT NULL
);
CREATE TABLE technestus_layers_private.grades(
 flock_id bigint NOT NULL, entry_on date NOT NULL, small integer NOT NULL CHECK(small>=0),
 standard integer NOT NULL CHECK(standard>=0), large integer NOT NULL CHECK(large>=0),
 other_grade text NOT NULL CHECK(other_grade IN ('ungraded','small','standard','large')),
 PRIMARY KEY(flock_id,entry_on),
 FOREIGN KEY(flock_id,entry_on) REFERENCES public.technestus_layer_days(flock_id,entry_on)
);
CREATE SEQUENCE technestus_layers_private.journal_ids AS bigint START WITH 8700000000000000 MAXVALUE 8799999999999999;
CREATE TABLE technestus_layers_private.sales(
 id uuid PRIMARY KEY, flock_id bigint NOT NULL REFERENCES public.technestus_layer_flocks(id),
 sale_on date NOT NULL, customer text NOT NULL, grade text NOT NULL CHECK(grade IN ('ungraded','small','standard','large')),
 units text NOT NULL CHECK(units IN ('egg','tray')), quantity integer NOT NULL CHECK(quantity>0),
 eggs integer NOT NULL CHECK(eggs>0), unit_price numeric(14,2) NOT NULL CHECK(unit_price>0),
 total numeric(14,2) NOT NULL CHECK(total>0), paid numeric(14,2) NOT NULL CHECK(paid>=0 AND paid<=total),
 method text NOT NULL, reference text NOT NULL, estimated_cost numeric(14,2), journal_id bigint UNIQUE NOT NULL,
 actor uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX layer_sales_flock_date ON technestus_layers_private.sales(flock_id,sale_on);
CREATE TABLE technestus_layers_private.payments(
 id uuid PRIMARY KEY, sale_id uuid NOT NULL REFERENCES technestus_layers_private.sales(id),
 received_on date NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('cash','mpesa','bank')), reference text NOT NULL,
 journal_id bigint UNIQUE NOT NULL, actor uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX layer_payments_sale_date ON technestus_layers_private.payments(sale_id,received_on);
CREATE UNIQUE INDEX layer_sales_payment_ref ON technestus_layers_private.sales(lower(reference)) WHERE method IN ('mpesa','bank') AND reference<>'';
CREATE UNIQUE INDEX layer_payments_ref ON technestus_layers_private.payments(lower(reference)) WHERE method IN ('mpesa','bank') AND reference<>'';

ALTER TABLE technestus_layers_private.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE technestus_layers_private.grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE technestus_layers_private.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE technestus_layers_private.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA technestus_layers_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA technestus_layers_private FROM PUBLIC,anon,authenticated;

CREATE FUNCTION technestus_layers_private.allowed_cost() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(public.can_module('expenses',false),false)
$$;
CREATE FUNCTION technestus_layers_private.allowed_sale(p_write boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(public.can_module('birds',p_write) AND public.can_module('sales',false)
  AND public.can_module('journals',false) AND (NOT p_write OR
    (public.can_module('sales',true) AND public.can_module('journals',true))),false)
$$;
CREATE FUNCTION technestus_layers_private.lock_request(p_flock bigint,p_key uuid,p_data jsonb,p_kind text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE prior technestus_layers_private.requests%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',false) IS DISTINCT FROM true OR public.can_module('birds',true) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Farm edit required' USING ERRCODE='42501';
 END IF;
 IF p_kind<>'daily' AND NOT technestus_layers_private.allowed_sale(true) THEN
   RAISE EXCEPTION 'Farm, Sales and Journal edit access required' USING ERRCODE='42501';
 END IF;
 IF p_key IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR length(p_data::text)>8000 THEN
   RAISE EXCEPTION 'Invalid request';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('technestus_layer_event:'||p_key::text,0));
 SELECT * INTO prior FROM technestus_layers_private.requests WHERE request_id=p_key;
 IF FOUND THEN
   IF (prior.actor,prior.flock_id,prior.kind,prior.request) IS DISTINCT FROM (auth.uid(),p_flock,p_kind,p_data) THEN
     RAISE EXCEPTION 'This request ID belongs to a different saved entry';
   END IF;
   RETURN prior.response || jsonb_build_object('replayed',true);
 END IF;
 PERFORM 1 FROM public.technestus_layer_flocks WHERE id=p_flock FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose a flock'; END IF;
 RETURN NULL;
END; $$;

CREATE FUNCTION technestus_layers_private.egg_balance(p_flock bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH day_tot AS (
  SELECT sum(d.eggs-d.rejects-d.sold-coalesce(g.small,0)-coalesce(g.standard,0)-coalesce(g.large,0)
    - CASE WHEN coalesce(g.other_grade,'ungraded')='ungraded' THEN d.other_eggs ELSE 0 END) ungraded,
   sum(coalesce(g.small,0)-CASE WHEN g.other_grade='small' THEN d.other_eggs ELSE 0 END) small,
   sum(coalesce(g.standard,0)-CASE WHEN g.other_grade='standard' THEN d.other_eggs ELSE 0 END) standard,
   sum(coalesce(g.large,0)-CASE WHEN g.other_grade='large' THEN d.other_eggs ELSE 0 END) large
  FROM public.technestus_layer_days d
  LEFT JOIN technestus_layers_private.grades g USING(flock_id,entry_on)
  WHERE d.flock_id=p_flock
 ), sales_tot AS (
  SELECT sum(eggs) FILTER(WHERE grade='ungraded') ungraded,sum(eggs) FILTER(WHERE grade='small') small,
    sum(eggs) FILTER(WHERE grade='standard') standard,sum(eggs) FILTER(WHERE grade='large') large
  FROM technestus_layers_private.sales WHERE flock_id=p_flock
 )
 SELECT jsonb_build_object(
  'ungraded',f.opening_eggs+coalesce(d.ungraded,0)-coalesce(s.ungraded,0),
  'small',coalesce(d.small,0)-coalesce(s.small,0),
  'standard',coalesce(d.standard,0)-coalesce(s.standard,0),
  'large',coalesce(d.large,0)-coalesce(s.large,0))
 FROM public.technestus_layer_flocks f CROSS JOIN day_tot d CROSS JOIN sales_tot s WHERE f.id=p_flock
$$;

-- Preserve older source/validation logic, but remove its direct bypass and redact cost fields.
ALTER FUNCTION public.technestus_layers_add_day(bigint,uuid,jsonb) SET SCHEMA technestus_layers_private;
ALTER FUNCTION public.technestus_layers_read() SET SCHEMA technestus_layers_private;
ALTER FUNCTION public.technestus_layers_days(bigint) SET SCHEMA technestus_layers_private;
REVOKE ALL ON FUNCTION technestus_layers_private.technestus_layers_add_day(bigint,uuid,jsonb),
 technestus_layers_private.technestus_layers_read(),technestus_layers_private.technestus_layers_days(bigint)
 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.technestus_layers_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb:=technestus_layers_private.technestus_layers_read();
BEGIN
 IF NOT technestus_layers_private.allowed_cost() THEN
  result:=jsonb_set(result,'{flocks}',(SELECT coalesce(jsonb_agg(v-'opening_cost' ORDER BY n),'[]'::jsonb)
    FROM jsonb_array_elements(result->'flocks') WITH ORDINALITY a(v,n)),false);
 END IF;
 RETURN result;
END; $$;
CREATE FUNCTION public.technestus_layers_days(p_flock bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg((CASE WHEN technestus_layers_private.allowed_cost() THEN entry ELSE entry-array['direct_cost','feed_cost'] END)
  - CASE WHEN technestus_layers_private.allowed_sale(false) THEN array[]::text[] ELSE array['revenue'] END
  || jsonb_build_object('linked',g.flock_id IS NOT NULL) ORDER BY ord),'[]'::jsonb)
 FROM jsonb_array_elements(technestus_layers_private.technestus_layers_days(p_flock)) WITH ORDINALITY a(entry,ord)
 LEFT JOIN technestus_layers_private.grades g ON g.flock_id=p_flock AND g.entry_on=(entry->>'entry_on')::date
$$;
CREATE FUNCTION public.technestus_layers_add_day(p_flock bigint,p_key uuid,p_data jsonb) RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous_day date;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',false) IS DISTINCT FROM true OR public.can_module('birds',true) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'Farm edit required' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.technestus_layer_flocks WHERE id=p_flock FOR UPDATE;
 SELECT d.entry_on INTO previous_day FROM public.technestus_layer_days d
  WHERE d.flock_id=p_flock AND d.request_id=p_key AND d.actor=auth.uid()
    AND NOT EXISTS(SELECT 1 FROM technestus_layers_private.requests r WHERE r.request_id=p_key);
 IF FOUND THEN RETURN previous_day; END IF;
 RAISE EXCEPTION 'Refresh Layers and use the linked daily entry; no older form data was saved.';
END; $$;

CREATE FUNCTION public.technestus_layers_linked_day(p_flock bigint,p_key uuid,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; f public.technestus_layer_flocks%ROWTYPE; d date; lay integer; rejected integer; used integer;
 sml integer; std integer; lrg integer; other text; bal bigint; add_to_grade bigint; qty numeric;
 chosen_feed text; stock technestus_feed_private.stock%ROWTYPE; cost numeric; direct_cost numeric;
BEGIN
 saved:=technestus_layers_private.lock_request(p_flock,p_key,p_data,'daily');
 IF saved IS NOT NULL THEN RETURN saved; END IF;
 SELECT * INTO f FROM public.technestus_layer_flocks WHERE id=p_flock;
 IF EXISTS(SELECT 1 FROM public.technestus_layer_days WHERE request_id=p_key) THEN
  RAISE EXCEPTION 'This daily request was already saved; create a new daily entry key only for a new date';
 END IF;
 d:=public.technestus_period_date(p_data->>'entry_on');
 IF d IS NULL OR d<f.entered_on OR d>(now() AT TIME ZONE 'Africa/Nairobi')::date OR EXISTS(
  SELECT 1 FROM technestus_layers_private.sales s WHERE s.flock_id=p_flock AND s.sale_on>d
 ) THEN RAISE EXCEPTION 'Use a date from flock intake through today, not before a posted egg sale'; END IF;
 lay:=coalesce(nullif(p_data->>'eggs','')::int,0);
 rejected:=coalesce(nullif(p_data->>'rejects','')::int,0);
 used:=coalesce(nullif(p_data->>'other_eggs','')::int,0);
 sml:=coalesce(nullif(p_data#>>'{grades,small}','')::int,0);
 std:=coalesce(nullif(p_data#>>'{grades,standard}','')::int,0);
 lrg:=coalesce(nullif(p_data#>>'{grades,large}','')::int,0);
 other:=coalesce(nullif(p_data->>'other_grade',''),'ungraded');
 IF lay NOT BETWEEN 0 AND 1000000 OR rejected NOT BETWEEN 0 AND lay OR used NOT BETWEEN 0 AND 1000000
   OR sml NOT BETWEEN 0 AND lay OR std NOT BETWEEN 0 AND lay OR lrg NOT BETWEEN 0 AND lay
   OR sml::bigint+std+lrg>lay-rejected OR other NOT IN ('ungraded','small','standard','large')
   OR nullif(p_data->>'sold','')::numeric<>0 OR nullif(p_data->>'revenue','')::numeric<>0
   OR nullif(p_data->>'feed_cost','') IS NOT NULL THEN
  RAISE EXCEPTION 'Check collection and grade counts; enter sales separately and select a stock feed';
 END IF;
 bal:=(technestus_layers_private.egg_balance(p_flock)->>other)::bigint;
 add_to_grade:=CASE other WHEN 'small' THEN sml WHEN 'standard' THEN std WHEN 'large' THEN lrg ELSE lay-rejected-sml-std-lrg END;
 IF used>bal+add_to_grade THEN RAISE EXCEPTION 'Eggs used exceed available stock in the selected grade'; END IF;
 qty:=coalesce(nullif(p_data->>'feed_kg','')::numeric,0);
 chosen_feed:=nullif(btrim(p_data->>'feed_key'),'');
 direct_cost:=nullif(p_data->>'direct_cost','')::numeric;
 IF direct_cost IS NOT NULL AND NOT technestus_layers_private.allowed_cost() THEN
   RAISE EXCEPTION 'Accounting view required to include a direct cost' USING ERRCODE='42501';
 END IF;
 IF qty NOT BETWEEN 0 AND 100000 OR qty<>round(qty,3) OR (qty>0)<>(chosen_feed IS NOT NULL) THEN
   RAISE EXCEPTION 'Choose one stock feed and enter valid kilograms, or leave both blank';
 END IF;
 IF qty>0 THEN
  -- Same stock lock as Receiving, so two modules cannot consume the same feed.
  PERFORM pg_catalog.pg_advisory_xact_lock(738811,1);
  SELECT * INTO stock FROM technestus_feed_private.stock s WHERE s.feed_key=chosen_feed FOR UPDATE;
  IF NOT FOUND OR qty>stock.kg THEN RAISE EXCEPTION 'Not enough feed in stock; record the feed received first'; END IF;
  cost:=CASE WHEN stock.kg=qty THEN stock.value_ksh ELSE round(stock.value_ksh*qty/stock.kg,2) END;
  UPDATE technestus_feed_private.stock s SET kg=s.kg-qty,value_ksh=s.value_ksh-cost WHERE s.feed_key=chosen_feed;
  INSERT INTO technestus_feed_private.moves(move_id,feed_key,day,kind,kg,amount,batch_kind,batch_id,batch_label,detail,actor)
  VALUES(p_key,chosen_feed,d,'issue',qty,cost,'birds','layer:'||p_flock::text,f.label,'Layer daily feed issue',auth.uid());
 END IF;
 PERFORM technestus_layers_private.technestus_layers_add_day(p_flock,p_key,
   p_data||jsonb_build_object('sold',0,'revenue',NULL,'feed_cost',cost,'direct_cost',direct_cost));
 -- A legacy daily request key must never generate a second feed issue.
 IF NOT EXISTS(SELECT 1 FROM public.technestus_layer_days d0 WHERE d0.flock_id=p_flock AND d0.entry_on=d AND d0.request_id=p_key)
   OR EXISTS(SELECT 1 FROM technestus_layers_private.grades z WHERE z.flock_id=p_flock AND z.entry_on=d)
 THEN RAISE EXCEPTION 'This day was already saved with a different version'; END IF;
 INSERT INTO technestus_layers_private.grades VALUES(p_flock,d,sml,std,lrg,other);
 saved:=jsonb_build_object('ok',true,'replayed',false,'entry_on',d);
 INSERT INTO technestus_layers_private.requests VALUES(p_key,p_flock,auth.uid(),'daily',p_data,saved);
 INSERT INTO public.audit_log(actor,module,record_id,action,old_value,new_value)
 VALUES(auth.uid(),'layer_days',p_flock::text||':'||d::text,'create',NULL,jsonb_build_object('entry_on',d,'feed_kg',qty,'eggs',lay,'rejects',rejected,'grades',p_data->'grades'));
 RETURN saved;
END; $$;

-- Do not post estimated operating costs as accounting entries: earlier feed receipts
-- were not posted to ledger inventory, and direct costs may have already been expensed.
CREATE FUNCTION technestus_layers_private.metrics(p_flock bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH observed AS (
  SELECT coalesce(sum(eggs-rejects),0) eggs,coalesce(sum(feed_kg),0) kg,
   coalesce(sum(coalesce(feed_cost,0)+coalesce(direct_cost,0)),0) cost,
   count(*) FILTER(WHERE (feed_kg>0 AND feed_cost IS NULL) OR direct_cost IS NULL) incomplete
  FROM public.technestus_layer_days WHERE flock_id=p_flock
 ), posted AS (
  SELECT coalesce(sum(total),0) rev,coalesce(sum(total-estimated_cost),0) margin,
    count(*) FILTER(WHERE estimated_cost IS NULL) incomplete
  FROM technestus_layers_private.sales WHERE flock_id=p_flock
 )
 SELECT jsonb_build_object('goodEggs',o.eggs,'feedKg',o.kg,
  'recordedCost',CASE WHEN o.incomplete=0 THEN o.cost END,
  'costPerTray',CASE WHEN o.incomplete=0 AND o.eggs>0 THEN round(30*o.cost/o.eggs,2) END,
  'costPerEggRaw',CASE WHEN o.incomplete=0 AND o.eggs>0 AND f.opening_eggs=0 THEN o.cost/o.eggs END,
  'saleRevenue',p.rev,'saleMargin',CASE WHEN p.incomplete=0 THEN p.margin END)
 FROM public.technestus_layer_flocks f CROSS JOIN observed o CROSS JOIN posted p WHERE f.id=p_flock
$$;
CREATE TABLE technestus_layers_private.journals(
 journal_id bigint PRIMARY KEY, body jsonb NOT NULL
);
ALTER TABLE technestus_layers_private.journals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON technestus_layers_private.journals FROM PUBLIC,anon,authenticated;
CREATE FUNCTION technestus_layers_private.protect_journal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF tg_op<>'INSERT' AND old.module='journals' AND old.payload ? 'layerEggEvent' THEN
  RAISE EXCEPTION 'This journal is managed in Layers and cannot be changed here';
 END IF;
 IF tg_op<>'DELETE' AND new.module='journals' AND new.payload ? 'layerEggEvent' AND NOT EXISTS(
  SELECT 1 FROM technestus_layers_private.journals j
  WHERE j.journal_id::text=new.record_id AND j.body=new.payload AND NOT new.deleted
 ) THEN RAISE EXCEPTION 'Invalid managed layer journal'; END IF;
 IF tg_op='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER technestus_layer_journal_guard BEFORE INSERT OR UPDATE OR DELETE ON public.app_records
FOR EACH ROW EXECUTE FUNCTION technestus_layers_private.protect_journal();

CREATE FUNCTION technestus_layers_private.post_journal(p_journal bigint,p_event uuid,p_on date,p_customer text,p_details text,p_lines jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE obj jsonb;
BEGIN
 obj:=jsonb_build_object('id',p_journal,'layerEggEvent',p_event,'date',p_on,'description',p_details||' · '||p_customer,
    'reference','EGG-'||p_event::text,'lines',p_lines);
 INSERT INTO technestus_layers_private.journals VALUES(p_journal,obj);
 INSERT INTO public.app_records(module,record_id,payload,deleted,version,updated_by)
  VALUES('journals',p_journal::text,obj,false,1,auth.uid());
 INSERT INTO public.audit_log(actor,module,record_id,action,old_value,new_value)
 VALUES(auth.uid(),'journals',p_journal::text,'create',NULL,obj);
END; $$;
CREATE FUNCTION technestus_layers_private.reserve_reference(p_method text,p_ref text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF p_method NOT IN ('mpesa','bank') OR p_ref='' THEN RETURN; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('technestus_layer_receipt:'||lower(p_ref),0));
 IF EXISTS(SELECT 1 FROM technestus_layers_private.sales WHERE method IN ('mpesa','bank') AND lower(reference)=lower(p_ref))
 OR EXISTS(SELECT 1 FROM technestus_layers_private.payments WHERE method IN ('mpesa','bank') AND lower(reference)=lower(p_ref))
 THEN RAISE EXCEPTION 'That payment reference has already been used in Layers'; END IF;
END; $$;

CREATE FUNCTION public.technestus_layers_egg_sale(p_flock bigint,p_key uuid,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; d date; buyer text; g text; u text; n integer; egg_n integer; p numeric; val numeric; received numeric;
 method_used text; ref text; acct text; lines jsonb; j bigint; direct numeric;
BEGIN
 saved:=technestus_layers_private.lock_request(p_flock,p_key,p_data,'sale');
 IF saved IS NOT NULL THEN RETURN saved; END IF;
 d:=public.technestus_period_date(p_data->>'sale_on');
 buyer:=btrim(coalesce(p_data->>'customer',''));
 g:=p_data->>'grade'; u:=p_data->>'units';
 n:=nullif(p_data->>'quantity','')::int; p:=nullif(p_data->>'unit_price','')::numeric;
 received:=coalesce(nullif(p_data->>'paid','')::numeric,0);
 method_used:=CASE WHEN received=0 THEN 'unpaid' ELSE p_data->>'method' END;
 ref:=btrim(coalesce(p_data->>'reference',''));
 IF d IS NULL OR d>(now() AT TIME ZONE 'Africa/Nairobi')::date
  OR d<(SELECT entered_on FROM public.technestus_layer_flocks WHERE id=p_flock)
  OR EXISTS(SELECT 1 FROM public.technestus_layer_days WHERE flock_id=p_flock AND entry_on>d)
  OR EXISTS(SELECT 1 FROM technestus_layers_private.sales WHERE flock_id=p_flock AND sale_on>d)
  OR length(buyer) NOT BETWEEN 1 AND 160 OR length(ref)>120
  OR g IS NULL OR g NOT IN ('ungraded','small','standard','large')
  OR u IS NULL OR u NOT IN ('egg','tray') OR n IS NULL OR n NOT BETWEEN 1 AND 1000000
  OR p IS NULL OR p NOT BETWEEN .01 AND 1000000 OR p<>round(p,2)
  OR received NOT BETWEEN 0 AND n*p OR received<>round(received,2)
  OR n*p>999999999999.99
  OR (received>0 AND (method_used IS NULL OR method_used NOT IN ('cash','mpesa','bank')))
 THEN RAISE EXCEPTION 'Check the date, customer, grade, units, price and amount received'; END IF;
 egg_n:=CASE WHEN u='tray' THEN n*30 ELSE n END;
 IF egg_n>(technestus_layers_private.egg_balance(p_flock)->>g)::bigint THEN
  RAISE EXCEPTION 'Not enough eggs available in this grade';
 END IF;
 PERFORM technestus_layers_private.reserve_reference(method_used,ref);
 val:=n*p;
 direct:=round(egg_n*(technestus_layers_private.metrics(p_flock)->>'costPerEggRaw')::numeric,2);
 IF direct>999999999999.99 THEN direct:=NULL; END IF;
 acct:=CASE WHEN method_used='cash' THEN '1000' ELSE '1010' END;
 lines:=jsonb_build_array(jsonb_build_object('account','4000','debit',0,'credit',val));
 IF received>0 THEN lines:=lines||jsonb_build_array(jsonb_build_object('account',acct,'debit',received,'credit',0)); END IF;
 IF val>received THEN lines:=lines||jsonb_build_array(jsonb_build_object('account','1100','debit',val-received,'credit',0)); END IF;
 j:=nextval('technestus_layers_private.journal_ids'::regclass);
 INSERT INTO technestus_layers_private.sales(id,flock_id,sale_on,customer,grade,units,quantity,eggs,unit_price,total,paid,method,reference,estimated_cost,journal_id,actor)
 VALUES(p_key,p_flock,d,buyer,g,u,n,egg_n,p,val,received,method_used,ref,direct,j,auth.uid());
 PERFORM technestus_layers_private.post_journal(j,p_key,d,buyer,'Table egg sale',lines);
 saved:=jsonb_build_object('ok',true,'replayed',false,'sale_id',p_key,'sale_on',d);
 INSERT INTO technestus_layers_private.requests VALUES(p_key,p_flock,auth.uid(),'sale',p_data,saved);
 RETURN saved;
END; $$;

CREATE FUNCTION public.technestus_layers_egg_payment(p_flock bigint,p_key uuid,p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE saved jsonb; s technestus_layers_private.sales%ROWTYPE; d date; a numeric; method_used text; ref text; rem numeric; j bigint;
BEGIN
 saved:=technestus_layers_private.lock_request(p_flock,p_key,p_data,'payment');
 IF saved IS NOT NULL THEN RETURN saved; END IF;
 SELECT * INTO s FROM technestus_layers_private.sales WHERE id=(p_data->>'sale_id')::uuid AND flock_id=p_flock;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an egg sale from this flock'; END IF;
 d:=public.technestus_period_date(p_data->>'received_on'); a:=nullif(p_data->>'amount','')::numeric;
 method_used:=p_data->>'method'; ref:=btrim(coalesce(p_data->>'reference',''));
 SELECT s.total-s.paid-coalesce(sum(amount),0) INTO rem FROM technestus_layers_private.payments WHERE sale_id=s.id;
 IF d IS NULL OR d NOT BETWEEN s.sale_on AND (now() AT TIME ZONE 'Africa/Nairobi')::date
  OR a IS NULL OR a NOT BETWEEN .01 AND rem OR a<>round(a,2)
  OR method_used IS NULL OR method_used NOT IN ('cash','mpesa','bank') OR length(ref)>120 THEN
  RAISE EXCEPTION 'Check date and payment method; amount may not exceed the amount due';
 END IF;
 PERFORM technestus_layers_private.reserve_reference(method_used,ref);
 j:=nextval('technestus_layers_private.journal_ids'::regclass);
 INSERT INTO technestus_layers_private.payments(id,sale_id,received_on,amount,method,reference,journal_id,actor)
 VALUES(p_key,s.id,d,a,method_used,ref,j,auth.uid());
 PERFORM technestus_layers_private.post_journal(j,p_key,d,s.customer,'Table egg sale receipt',jsonb_build_array(
  jsonb_build_object('account',CASE WHEN method_used='cash' THEN '1000' ELSE '1010' END,'debit',a,'credit',0),
  jsonb_build_object('account','1100','debit',0,'credit',a)));
 saved:=jsonb_build_object('ok',true,'replayed',false,'payment_id',p_key,'received_on',d);
 INSERT INTO technestus_layers_private.requests VALUES(p_key,p_flock,auth.uid(),'payment',p_data,saved);
 RETURN saved;
END; $$;

CREATE FUNCTION public.technestus_layers_linked_read(p_flock bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE cost_ok boolean:=technestus_layers_private.allowed_cost(); sale_ok boolean:=technestus_layers_private.allowed_sale(false);
 stats jsonb; balances jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',false) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Farm view required' USING ERRCODE='42501';
 END IF;
 balances:=technestus_layers_private.egg_balance(p_flock);
 IF balances IS NULL THEN RAISE EXCEPTION 'Choose a flock'; END IF;
 stats:=technestus_layers_private.metrics(p_flock)-'costPerEggRaw';
 IF NOT cost_ok THEN stats:=stats-array['recordedCost','costPerTray','saleMargin']; END IF;
 IF NOT sale_ok THEN stats:=stats-array['saleRevenue','saleMargin']; END IF;
 RETURN jsonb_build_object('grades',balances,'canDaily',public.can_module('birds',true),
  'canSell',technestus_layers_private.allowed_sale(true),'canViewCosts',cost_ok,'metrics',stats,
  'latestSaleOn',(SELECT max(sale_on) FROM technestus_layers_private.sales WHERE flock_id=p_flock),
  'feed',coalesce((SELECT jsonb_agg(jsonb_build_object('key',feed_key,'feed',feed_name,'kg',kg) ORDER BY feed_name)
    FROM technestus_feed_private.stock),'[]'::jsonb),
  'sales',CASE WHEN sale_ok THEN coalesce((SELECT jsonb_agg(
   jsonb_build_object('id',s.id,'sale_on',s.sale_on,'customer',s.customer,'grade',s.grade,'units',s.units,'quantity',s.quantity,
    'eggs',s.eggs,'unit_price',s.unit_price,'total',s.total,'paid',s.paid+p.collected,'balance',s.total-s.paid-p.collected,
    'margin',CASE WHEN cost_ok THEN s.total-s.estimated_cost END,'reference',s.reference,'method',s.method,'payments',p.history)
   ORDER BY s.sale_on DESC,s.created_at DESC)
  FROM technestus_layers_private.sales s CROSS JOIN LATERAL (
    SELECT coalesce(sum(q.amount),0) collected,coalesce(jsonb_agg(jsonb_build_object('received_on',q.received_on,
      'amount',q.amount,'method',q.method,'reference',q.reference) ORDER BY q.received_on,q.created_at),'[]'::jsonb) history
    FROM technestus_layers_private.payments q WHERE q.sale_id=s.id
  ) p WHERE s.flock_id=p_flock),'[]'::jsonb) ELSE '[]'::jsonb END);
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA technestus_layers_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.technestus_layers_read(),public.technestus_layers_days(bigint),
 public.technestus_layers_add_day(bigint,uuid,jsonb),public.technestus_layers_linked_read(bigint),
 public.technestus_layers_linked_day(bigint,uuid,jsonb),public.technestus_layers_egg_sale(bigint,uuid,jsonb),
 public.technestus_layers_egg_payment(bigint,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_layers_read(),public.technestus_layers_days(bigint),
 public.technestus_layers_add_day(bigint,uuid,jsonb),public.technestus_layers_linked_read(bigint),
 public.technestus_layers_linked_day(bigint,uuid,jsonb),public.technestus_layers_egg_sale(bigint,uuid,jsonb),
 public.technestus_layers_egg_payment(bigint,uuid,jsonb) TO authenticated;

-- One request for a consistent, permission-checked operational stock snapshot.
CREATE OR REPLACE FUNCTION public.technestus_farm_stock_summary() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 sales_ok boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('incubators',false) IS DISTINCT FROM true
    OR public.can_module('eggs',false) IS DISTINCT FROM true OR public.can_module('hatches',false) IS DISTINCT FROM true
    OR public.can_module('brooding',false) IS DISTINCT FROM true OR public.can_module('birds',false) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Full Farm view is required' USING ERRCODE='42501'; END IF;
 sales_ok:=public.can_module('sales',false) IS TRUE;
 RETURN jsonb_build_object(
  'today',(now() AT TIME ZONE 'Africa/Nairobi')::date,'asOf',now(),
  'machines',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'name',payload->>'name','capacity',payload->>'capacity','status',payload->>'status'))
    FROM public.app_records WHERE module='incubators' AND NOT deleted),'[]'::jsonb),
  'eggs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'batch',payload->>'batch','breed',payload->>'breed','date',payload->>'date','quantity',payload->>'quantity'))
    FROM public.app_records WHERE module='eggs' AND NOT deleted),'[]'::jsonb),
  'hatches',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id',r.record_id,'batch',r.payload->>'batch','breed',r.payload->>'breed','egg',r.payload->>'eggBatchId','machineId',r.payload->>'machineId','machine',r.payload->>'machine',
    'set',r.payload->>'setDate','due',r.payload->>'hatchDate','transferDue',r.payload->>'transferDate','transferred',r.payload->>'actualTransferDate',
    'actual',r.payload->>'actualHatchDate','hatched',r.payload->>'hatched','eggs',r.payload->>'eggsSet','saleable',b.saleable,
    'moved',coalesce((SELECT sum(m.quantity) FROM public.technestus_batch_movements m WHERE m.hatch_id=r.record_id AND m.from_module='hatches'),0)))
    FROM public.app_records r LEFT JOIN public.technestus_hatch_cost_basis b ON b.hatch_id=r.record_id
    WHERE r.module='hatches' AND NOT r.deleted),'[]'::jsonb),
  'brooding',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'batch',payload->>'batch','breed',payload->>'breed','born',payload->>'hatchDate',
    'origin',payload->>'chainHatchId','count',payload->>'current','house',payload->>'location'))
    FROM public.app_records WHERE module='brooding' AND NOT deleted),'[]'::jsonb),
  'birds',coalesce((SELECT jsonb_agg(jsonb_build_object('id',record_id,'batch',payload->>'batch','breed',payload->>'breed','born',payload->>'hatchDate',
    'origin',payload->>'chainHatchId','count',payload->>'quantity','house',payload->>'location'))
    FROM public.app_records WHERE module='birds' AND NOT deleted),'[]'::jsonb),
  'holds',CASE WHEN sales_ok THEN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',g.stock,'confirmed',g.confirmed,'quoted',g.quoted)) FROM (
    SELECT d.stock,sum(d.confirmed) confirmed,sum(d.quoted) quoted FROM (
      SELECT payload->>'stock' stock,greatest(0,(payload->>'quantity')::int-(CASE WHEN coalesce(payload->>'outside','')~'^[0-9]{1,7}$' THEN (payload->>'outside')::int ELSE 0 END)) confirmed,0 quoted
      FROM public.technestus_reservations WHERE stage='open' AND coalesce(payload->>'quantity','')~'^[0-9]{1,7}$'
      UNION ALL SELECT stock_id,0,own_qty FROM public.technestus_customer_quotes WHERE stage='quoted' AND hold_until>now() AND expires_at>now() AND own_qty>0
    ) d WHERE nullif(d.stock,'') IS NOT NULL GROUP BY d.stock) g
  ),'[]'::jsonb) ELSE NULL END,
  'outside',CASE WHEN sales_ok THEN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',l.id::text,'batch',coalesce(nullif(l.batch_number,''),l.reference),
      'breed',l.breed,'born',l.born,'received',l.received,'count',l.quantity-coalesce(a.used,0),'held',coalesce(a.held,0)))
    FROM public.technestus_outside_lots l LEFT JOIN LATERAL (
      SELECT sum(o.quantity) FILTER(WHERE r.stage='closed') used,sum(o.quantity) FILTER(WHERE r.stage='open') held
      FROM public.technestus_outside_allocations o JOIN public.technestus_reservations r ON r.id=o.booking WHERE o.lot=l.id
    ) a ON true WHERE l.quantity-coalesce(a.used,0)>0
  ),'[]'::jsonb) ELSE NULL END,
  'layers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id::text,'label',f.label,'breed',f.breed,'type',f.bird_type,'born',f.born_on,'house',f.house,
    'originKind',f.source_kind,'originId',f.source_id,'originRef',f.source_ref,
    'starting',f.quantity,'birds',f.quantity-coalesce(z.removed,0),'eggs',f.opening_eggs+coalesce(z.eggs,0)-coalesce((SELECT sum(s.eggs) FROM technestus_layers_private.sales s WHERE s.flock_id=f.id),0),
    'last',z.last_on,'first',z.first_egg,'phase',CASE WHEN f.quantity-coalesce(z.removed,0)=0 THEN 'closed'
      ELSE coalesce(z.phase,f.intake_stage) END))
    FROM public.technestus_layer_flocks f LEFT JOIN LATERAL (
      SELECT sum(d.deaths+d.removed) removed,sum(d.eggs-d.rejects-d.sold-d.other_eggs) eggs,max(d.entry_on) last_on,
      min(d.entry_on) FILTER(WHERE d.eggs>0) first_egg,
      (array_agg(CASE WHEN d.eggs>0 THEN 'laying' ELSE d.phase END ORDER BY d.entry_on DESC)
          FILTER(WHERE d.eggs>0 OR d.phase<>''))[1] phase
      FROM public.technestus_layer_days d WHERE d.flock_id=f.id
    ) z ON true),'[]'::jsonb)
 );
END; $$;

REVOKE ALL ON FUNCTION public.technestus_farm_stock_summary() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_farm_stock_summary() TO authenticated;

COMMIT;
