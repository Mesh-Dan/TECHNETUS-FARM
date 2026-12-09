begin;

CREATE OR REPLACE FUNCTION public.technestus_batch_trace_read() RETURNS jsonb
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
  'outside',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id::text,'supplier',l.supplier,'breed',l.breed,'born',l.born,'received',l.received,'count',l.quantity,'cost',l.total_cost,'reference',l.reference,'batchNumber',l.batch_number,
    'held',coalesce((SELECT sum(a.quantity) FROM public.technestus_outside_allocations a JOIN public.technestus_reservations b ON b.id=a.booking AND b.stage='open' WHERE a.lot=l.id),0)))
    FROM public.technestus_outside_lots l),'[]'),
  'allocations',coalesce((SELECT jsonb_agg(jsonb_build_object('booking',a.booking::text,'lot',a.lot::text,'quantity',a.quantity,'cost',a.cost))
    FROM public.technestus_outside_allocations a JOIN public.technestus_reservations r ON r.id=a.booking WHERE r.stage IN ('open','closed')),'[]'),
  'orders',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id::text,'stage',r.stage,'date',coalesce(r.pickup_date::text,r.payload->>'date'),'customer',case when r.stage='open' then r.payload->>'customer' end,'stock',r.payload->>'stock',
   'quantity',r.payload->>'quantity','outside',r.payload->>'outside','price',r.payload->>'price','sale',r.sale_id,'posted',r.payload->'posted','version',r.version,
   'hatch',s.payload->>'farmHatchId','farmCost',s.payload->>'farmBirdCost','farmQty',s.payload->>'farmChicksSold','paid',s.payload->>'paid','balance',s.payload->>'balance'))
   FROM public.technestus_reservations r LEFT JOIN public.app_records s ON s.module='sales' AND s.record_id=r.sale_id AND NOT s.deleted
   WHERE r.stage IN ('open','closed')),'[]'),
  -- Only explicit mortality links to lifecycle movements are eligible. Historical free-text
  -- labels, pre-transfer losses and outside lots do not change this farm saleable basis.
  'mortality',coalesce((SELECT jsonb_agg(jsonb_build_object(
       'id',d.record_id,'hatch',m.hatch_id,'module',m.to_module,'lot',m.id::text,
       'label',coalesce(nullif(a.payload->>'batch',''),'Lot '||m.id::text),
       'date',d.payload->>'date','qty',d.payload->>'quantity') ORDER BY d.payload->>'date',d.record_id)
    FROM public.app_records d
    JOIN public.technestus_batch_movements m
      ON m.id::text=d.payload->>'batchRecordId' AND m.to_module=d.payload->>'batchSource'
    LEFT JOIN public.app_records a ON a.module=m.to_module AND a.record_id=m.id::text AND NOT a.deleted
    WHERE d.module='mortality' AND NOT d.deleted AND m.to_module IN('brooding','birds')
      AND public.can_module('mortality',false)),'[]'),
  'expenses',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.record_id,'date',e.payload->>'date','category',e.payload->>'category',
    'label',e.payload->>'description','amount',e.payload->>'amount','hatch',l.hatch,'lot',l.outside_lot::text))
    FROM public.app_records e LEFT JOIN public.technestus_batch_expense_links l ON l.expense=e.record_id WHERE e.module='expenses' AND NOT e.deleted),'[]'));
END;
$$;


commit;
