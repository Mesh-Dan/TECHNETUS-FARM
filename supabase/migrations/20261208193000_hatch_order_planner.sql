BEGIN;

-- A single read-only snapshot prevents counting an atomic flock move or pickup twice.
CREATE FUNCTION public.technestus_hatch_order_snapshot() RETURNS jsonb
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
    ),'[]'::jsonb)
  ) INTO out;
  RETURN out;
END;
$$;
REVOKE ALL ON FUNCTION public.technestus_hatch_order_snapshot() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_hatch_order_snapshot() TO authenticated;
COMMIT;
