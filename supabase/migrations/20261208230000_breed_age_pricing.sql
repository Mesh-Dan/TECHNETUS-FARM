BEGIN;
CREATE TABLE public.technestus_breed_prices (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 breed text NOT NULL CHECK(length(btrim(breed)) BETWEEN 1 AND 80),
 breed_key text GENERATED ALWAYS AS (lower(btrim(breed))) STORED,
 min_age integer NOT NULL,
 max_age integer NOT NULL,
 price numeric(9,2) NOT NULL CHECK(price>0),
 revision integer NOT NULL DEFAULT 1,
 actor uuid NOT NULL REFERENCES auth.users(id),
 CHECK(min_age>=0 AND max_age>=min_age AND max_age<=365)
);
CREATE INDEX technestus_breed_prices_lookup ON public.technestus_breed_prices(breed_key,min_age,max_age);
ALTER TABLE public.technestus_breed_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_breed_prices FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.technestus_breed_prices_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sales view required'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',id::text,'breed',breed,'min',min_age,'max',max_age,'price',price,'revision',revision)
    ORDER BY breed_key,min_age,max_age) FROM public.technestus_breed_prices),'[]'::jsonb);
END;
$$;
CREATE FUNCTION public.technestus_breed_prices_change(p_action text,p_id bigint DEFAULT NULL,p_revision integer DEFAULT NULL,
 p_breed text DEFAULT NULL,p_min integer DEFAULT NULL,p_max integer DEFAULT NULL,p_price numeric DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE oldrow public.technestus_breed_prices%ROWTYPE; k bigint;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true OR public.can_module('sales',true) IS DISTINCT FROM true
   THEN RAISE EXCEPTION 'Sales edit required'; END IF;
 IF p_action IS NULL OR p_action NOT IN ('add','update','remove') OR (p_action='add' AND p_id IS NOT NULL) THEN RAISE EXCEPTION 'Invalid price action'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technestus_breed_age_pricing',0));
 IF p_action<>'add' THEN
  SELECT * INTO oldrow FROM public.technestus_breed_prices WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR oldrow.revision IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('status','conflict'); END IF;
 END IF;
 IF p_action='remove' THEN
  DELETE FROM public.technestus_breed_prices WHERE id=p_id;
  RETURN jsonb_build_object('status','ok');
 END IF;
 IF length(btrim(coalesce(p_breed,''))) NOT BETWEEN 1 AND 80 OR p_min IS NULL OR p_max IS NULL OR p_min<0 OR p_max<p_min
 OR p_max>365 OR p_price IS NULL OR p_price<=0 OR p_price>9999999.99 OR scale(p_price)>2 THEN
   RAISE EXCEPTION 'Enter a breed, ages from 0 to 365 days, and a positive two-decimal price';
 END IF;
 IF EXISTS(SELECT 1 FROM public.technestus_breed_prices WHERE breed_key=lower(btrim(p_breed))
  AND min_age<=p_max AND max_age>=p_min AND id IS DISTINCT FROM p_id) THEN
   RAISE EXCEPTION 'Age ranges overlap for this breed';
 END IF;
 IF p_action='add' THEN
  INSERT INTO public.technestus_breed_prices(breed,min_age,max_age,price,actor)
   VALUES(btrim(p_breed),p_min,p_max,p_price,auth.uid()) RETURNING id INTO k;
 ELSE
  UPDATE public.technestus_breed_prices SET breed=btrim(p_breed),min_age=p_min,max_age=p_max,price=p_price,
   revision=revision+1,actor=auth.uid() WHERE id=p_id;
  k:=p_id;
 END IF;
 RETURN jsonb_build_object('status','ok','id',k::text);
END;
$$;
CREATE FUNCTION public.technestus_quote_farm_unit_cost(p_stock text) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true OR public.can_module('birds',false) IS DISTINCT FROM true
   THEN RETURN NULL; END IF;
 SELECT payload INTO r FROM public.app_records WHERE module='birds' AND record_id=p_stock AND NOT deleted;
 IF NOT FOUND OR NOT (r ? 'chainMovementId') OR NOT coalesce(r->>'unitCost' ~ '^[0-9]{1,9}(\.[0-9]{1,6})?$',false) THEN RETURN NULL; END IF;
 RETURN (r->>'unitCost')::numeric;
END;
$$;
REVOKE ALL ON FUNCTION public.technestus_breed_prices_read(),public.technestus_breed_prices_change(text,bigint,integer,text,integer,integer,numeric),public.technestus_quote_farm_unit_cost(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_breed_prices_read(),public.technestus_breed_prices_change(text,bigint,integer,text,integer,integer,numeric),public.technestus_quote_farm_unit_cost(text) TO authenticated;
COMMIT;
