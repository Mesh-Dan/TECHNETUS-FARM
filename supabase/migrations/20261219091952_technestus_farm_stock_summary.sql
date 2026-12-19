BEGIN;

-- One request for a consistent, permission-checked operational stock snapshot.
CREATE FUNCTION public.technestus_farm_stock_summary() RETURNS jsonb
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
    'starting',f.quantity,'birds',f.quantity-coalesce(z.removed,0),'eggs',f.opening_eggs+coalesce(z.eggs,0),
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
