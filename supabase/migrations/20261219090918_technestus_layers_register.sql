BEGIN;
CREATE TABLE public.technestus_layer_flocks(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id uuid UNIQUE NOT NULL,
 label text NOT NULL CHECK(char_length(label) BETWEEN 1 AND 100),
 bird_type text NOT NULL CHECK(bird_type IN ('commercial','kienyeji','other')),
 breed text NOT NULL CHECK(char_length(breed) BETWEEN 1 AND 100),
 source_kind text NOT NULL CHECK(source_kind IN ('farm','supplier')),
 source_id text,
 source_ref text NOT NULL CHECK(char_length(source_ref) BETWEEN 1 AND 120),
 origin jsonb NOT NULL DEFAULT '{}'::jsonb,
 supplier text NOT NULL CHECK(char_length(supplier)<=120),
 supplier_contact text NOT NULL CHECK(char_length(supplier_contact)<=160),
 purchase_on date,
 born_on date,
 entered_on date NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 opening_eggs integer NOT NULL DEFAULT 0 CHECK(opening_eggs BETWEEN 0 AND 1000000),
 opening_cost numeric(14,2) CHECK(opening_cost>=0),
 house text NOT NULL CHECK(char_length(house)<=100),
 intake_stage text NOT NULL CHECK(intake_stage IN ('chicks','pullets','laying')),
 notes text NOT NULL CHECK(char_length(notes)<=500),
 actor uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(born_on IS NULL OR born_on<=entered_on),
 CHECK(purchase_on IS NULL OR (purchase_on<=entered_on AND (born_on IS NULL OR purchase_on>=born_on))),
 CHECK(source_kind<>'supplier' OR (purchase_on IS NOT NULL AND char_length(supplier)>0)),
 CHECK(source_kind<>'farm' OR source_id IS NOT NULL)
);
CREATE UNIQUE INDEX technestus_layer_source_once ON public.technestus_layer_flocks(source_kind,source_id) WHERE source_id IS NOT NULL;
CREATE UNIQUE INDEX technestus_layer_purchase_once ON public.technestus_layer_flocks(lower(supplier),lower(source_ref)) WHERE source_kind='supplier' AND source_id IS NULL;
CREATE TABLE public.technestus_layer_days(
 flock_id bigint NOT NULL REFERENCES public.technestus_layer_flocks(id),
 entry_on date NOT NULL,
 request_id uuid NOT NULL UNIQUE,
 eggs integer NOT NULL CHECK(eggs BETWEEN 0 AND 1000000),
 rejects integer NOT NULL CHECK(rejects BETWEEN 0 AND eggs),
 sold integer NOT NULL CHECK(sold BETWEEN 0 AND 1000000),
 other_eggs integer NOT NULL CHECK(other_eggs BETWEEN 0 AND 1000000),
 deaths integer NOT NULL CHECK(deaths BETWEEN 0 AND 1000000),
 removed integer NOT NULL CHECK(removed BETWEEN 0 AND 1000000),
 feed_kg numeric(14,3) NOT NULL CHECK(feed_kg>=0),
 feed_cost numeric(14,2) CHECK(feed_cost>=0),
 direct_cost numeric(14,2) CHECK(direct_cost>=0),
 revenue numeric(14,2) CHECK(revenue>=0),
 weight_g numeric(10,1) CHECK(weight_g>0),
 phase text NOT NULL CHECK(phase IN ('','rearing','pullets','laying')),
 notes text NOT NULL CHECK(char_length(notes)<=500),
 actor uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(flock_id,entry_on),
 CHECK(sold>0 OR coalesce(revenue,0)=0)
);
ALTER TABLE public.technestus_layer_flocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technestus_layer_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_layer_flocks,public.technestus_layer_days FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.technestus_layers_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',false) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Farm view required' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object(
  'today',(now() AT TIME ZONE 'Africa/Nairobi')::date,
  'flocks',coalesce((SELECT jsonb_agg(to_jsonb(f)-'actor'-'request_id' ORDER BY f.id DESC) FROM public.technestus_layer_flocks f),'[]'::jsonb),
  'hatches',CASE WHEN public.can_module('hatches',false) THEN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',r.record_id,'ref',r.payload->>'batch','breed',r.payload->>'breed','born',r.payload->>'actualHatchDate','quantity',r.payload->>'hatched','egg_ref',e.payload->>'batch') ORDER BY r.payload->>'actualHatchDate' DESC)
    FROM public.app_records r LEFT JOIN public.app_records e ON e.module='eggs' AND NOT e.deleted AND e.record_id=r.payload->>'eggBatchId' AND public.can_module('eggs',false)
    WHERE r.module='hatches' AND NOT r.deleted AND coalesce(r.payload->>'actualHatchDate','')~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      AND coalesce(r.payload->>'hatched','')~'^[1-9][0-9]{0,6}$'
      AND NOT EXISTS(SELECT FROM public.technestus_layer_flocks f WHERE f.source_kind='farm' AND f.source_id=r.record_id)
  ),'[]'::jsonb) ELSE '[]'::jsonb END,
  'outside',CASE WHEN public.can_module('sales',false) THEN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',l.id::text,'ref',l.reference,'supplier',l.supplier,'breed',l.breed,'born',l.born,'received',l.received,'quantity',l.quantity)
      ORDER BY l.received DESC,l.id DESC) FROM public.technestus_outside_lots l
    WHERE NOT EXISTS(SELECT FROM public.technestus_layer_flocks f WHERE f.source_kind='supplier' AND f.source_id=l.id::text)
  ),'[]'::jsonb) ELSE '[]'::jsonb END
 );
END; $$;

CREATE FUNCTION public.technestus_layers_days(p_flock bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',false) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Farm view required' USING ERRCODE='42501';
 END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(d)-'actor'-'request_id' ORDER BY entry_on) FROM public.technestus_layer_days d WHERE flock_id=p_flock),'[]'::jsonb);
END; $$;

CREATE FUNCTION public.technestus_layers_add_flock(p_key uuid,p_data jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 caller uuid:=auth.uid(); kind text:=p_data->>'source_kind'; sid text:=nullif(p_data->>'source_id','');
 ref text:=btrim(coalesce(p_data->>'source_ref','')); source jsonb; source_qty integer;
 supplied_by text:=btrim(coalesce(p_data->>'supplier','')); strain text:=btrim(coalesce(p_data->>'breed',''));
 born date:=nullif(p_data->>'born_on','')::date; bought date:=nullif(p_data->>'purchase_on','')::date;
 entered date:=(p_data->>'entered_on')::date; qty integer:=(p_data->>'quantity')::integer;
 history jsonb:='{}'::jsonb; result bigint;
BEGIN
 IF caller IS NULL OR public.can_module('birds',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Farm edit required' USING ERRCODE='42501'; END IF;
 IF p_key IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR char_length(p_data::text)>8000
    OR entered>(now() AT TIME ZONE 'Africa/Nairobi')::date OR entered<date '2000-01-01' OR (p_data->>'inventory_confirmed') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Check intake date and confirm these are dedicated layer birds'; END IF;
 SELECT id INTO result FROM public.technestus_layer_flocks WHERE request_id=p_key AND actor=caller;
 IF FOUND THEN RETURN result; END IF;
 IF kind='farm' THEN
  IF public.can_module('hatches',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Hatchery view required' USING ERRCODE='42501'; END IF;
  SELECT r.payload INTO source FROM public.app_records r WHERE r.record_id=sid AND r.module='hatches' AND NOT r.deleted;
  IF NOT FOUND OR coalesce(source->>'hatched','') !~ '^[1-9][0-9]{0,6}$' OR nullif(source->>'actualHatchDate','') IS NULL THEN RAISE EXCEPTION 'Choose a hatch with a confirmed date and actual chicks'; END IF;
  source_qty:=(source->>'hatched')::int; born:=(source->>'actualHatchDate')::date;
  ref:=coalesce(nullif(source->>'batch',''),sid); strain:=coalesce(nullif(btrim(source->>'breed'),''),strain);
  bought:=NULL; supplied_by:='';
  history:=jsonb_build_object('hatch_ref',ref,'hatch_date',born,'chicks_hatched',source_qty,'eggs_set',source->>'eggsSet',
    'egg_ref',(SELECT e.payload->>'batch' FROM public.app_records e WHERE e.module='eggs' AND e.record_id=source->>'eggBatchId' AND NOT e.deleted AND public.can_module('eggs',false)));
 ELSIF kind='supplier' AND sid IS NOT NULL THEN
  IF public.can_module('sales',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sales view required to link supplier lots' USING ERRCODE='42501'; END IF;
  SELECT l.quantity,l.born,l.received,l.reference,l.supplier,l.breed INTO source_qty,born,bought,ref,supplied_by,strain
  FROM public.technestus_outside_lots l WHERE l.id::text=sid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a received supplier lot'; END IF;
  history:=jsonb_build_object('lot_quantity',source_qty,'received_on',bought);
 END IF;
 IF source_qty IS NOT NULL AND qty>source_qty THEN RAISE EXCEPTION 'Layer intake exceeds the original batch count'; END IF;
 INSERT INTO public.technestus_layer_flocks(request_id,label,bird_type,breed,source_kind,source_id,source_ref,origin,supplier,supplier_contact,purchase_on,born_on,entered_on,quantity,opening_eggs,opening_cost,house,intake_stage,notes,actor)
 VALUES(p_key,btrim(p_data->>'label'),p_data->>'bird_type',strain,kind,sid,ref,history,supplied_by,btrim(coalesce(p_data->>'supplier_contact','')),
 bought,born,entered,qty,coalesce(nullif(p_data->>'opening_eggs','')::int,0),nullif(p_data->>'opening_cost','')::numeric,
 btrim(coalesce(p_data->>'house','')),p_data->>'intake_stage',btrim(coalesce(p_data->>'notes','')),caller)
 ON CONFLICT(request_id) DO NOTHING RETURNING id INTO result;
 IF result IS NULL THEN
  SELECT id INTO result FROM public.technestus_layer_flocks WHERE request_id=p_key AND actor=caller;
  IF result IS NULL THEN RAISE EXCEPTION 'Could not verify the submitted request'; END IF;
 END IF;
 RETURN result;
END; $$;

CREATE FUNCTION public.technestus_layers_add_day(p_flock bigint,p_key uuid,p_data jsonb) RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 caller uuid:=auth.uid(); f public.technestus_layer_flocks%ROWTYPE;
 chosen_day date:=(p_data->>'entry_on')::date; last_day date; replay_day date; hens_left bigint; eggs_left bigint;
 lay integer:=coalesce(nullif(p_data->>'eggs','')::int,0); broken integer:=coalesce(nullif(p_data->>'rejects','')::int,0);
 sold_now integer:=coalesce(nullif(p_data->>'sold','')::int,0); used integer:=coalesce(nullif(p_data->>'other_eggs','')::int,0);
 dead integer:=coalesce(nullif(p_data->>'deaths','')::int,0); removals integer:=coalesce(nullif(p_data->>'removed','')::int,0);
BEGIN
 IF caller IS NULL OR public.can_module('birds',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Farm edit required' USING ERRCODE='42501'; END IF;
 IF p_key IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR length(p_data::text)>8000 OR chosen_day IS NULL
    OR chosen_day>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'Check the log date'; END IF;
 SELECT * INTO f FROM public.technestus_layer_flocks WHERE id=p_flock FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose a flock'; END IF;
 SELECT entry_on INTO replay_day FROM public.technestus_layer_days WHERE request_id=p_key AND flock_id=p_flock AND actor=caller;
 IF FOUND THEN RETURN replay_day; END IF;
 SELECT max(entry_on),f.quantity-coalesce(sum(deaths+removed),0),f.opening_eggs+coalesce(sum(eggs-rejects-sold-other_eggs),0)
 INTO last_day,hens_left,eggs_left FROM public.technestus_layer_days WHERE flock_id=p_flock;
 IF chosen_day<f.entered_on OR chosen_day<=last_day THEN RAISE EXCEPTION 'Use a new date after the last saved day; saved days are not overwritten'; END IF;
 IF dead::bigint+removals>hens_left OR (hens_left=0 AND lay>0) THEN RAISE EXCEPTION 'Bird removals or collection exceed the recorded flock'; END IF;
 IF sold_now::bigint+used>eggs_left+lay-broken THEN RAISE EXCEPTION 'Eggs sold or used exceed available good eggs'; END IF;
 INSERT INTO public.technestus_layer_days(flock_id,entry_on,request_id,eggs,rejects,sold,other_eggs,deaths,removed,feed_kg,feed_cost,direct_cost,revenue,weight_g,phase,notes,actor)
 VALUES(p_flock,chosen_day,p_key,lay,broken,sold_now,used,dead,removals,coalesce(nullif(p_data->>'feed_kg','')::numeric,0),
 nullif(p_data->>'feed_cost','')::numeric,nullif(p_data->>'direct_cost','')::numeric,nullif(p_data->>'revenue','')::numeric,
 nullif(p_data->>'weight_g','')::numeric,coalesce(p_data->>'phase',''),btrim(coalesce(p_data->>'notes','')),caller);
 RETURN chosen_day;
END; $$;

REVOKE ALL ON FUNCTION public.technestus_layers_read(), public.technestus_layers_days(bigint), public.technestus_layers_add_flock(uuid,jsonb), public.technestus_layers_add_day(bigint,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_layers_read(), public.technestus_layers_days(bigint), public.technestus_layers_add_flock(uuid,jsonb), public.technestus_layers_add_day(bigint,uuid,jsonb) TO authenticated;
COMMIT;
