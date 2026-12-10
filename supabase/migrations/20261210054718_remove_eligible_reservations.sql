begin;

alter table public.technestus_reservations
  add column removed_at timestamptz,
  add constraint technestus_reservations_removed_cancelled check (removed_at is null or stage='cancelled');

-- Booking history is retained. Financial and customer order records use the
-- existing cancellation/refund workflows, even when the net deposit is zero.
create function public.technestus_reservation_can_remove(p_id bigint)
returns boolean language sql stable security invoker set search_path=''
as $$
  select not exists(select 1 from public.technestus_reservation_payments where reservation_id=p_id)
     and not exists(select 1 from public.technestus_customer_quotes where reservation_id=p_id)
     and not exists(select 1 from public.technestus_customer_portal_links where reservation_id=p_id);
$$;

create function public.technestus_remove_reservation(p_id bigint,p_version integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); b public.technestus_reservations%rowtype;
begin
  if actor is null or public.is_admin() is distinct from true
     or public.can_module('sales',false) is distinct from true
     or public.can_module('sales',true) is distinct from true
    then raise exception 'Administrator with Sales Edit required' using errcode='42501'; end if;
  if p_id is null or p_id not between 1 and 9007199254740991
     or p_version is null or p_version<1 then raise exception 'Invalid reservation request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_id::text,0));
  select * into b from public.technestus_reservations where id=p_id for update;
  if not found or b.removed_at is not null or b.version is distinct from p_version
    then return jsonb_build_object('status','conflict'); end if;
  if b.stage not in ('open','cancelled') or b.sale_id is not null or b.pickup_date is not null
     or b.payload ? 'posted' or coalesce(b.payload->>'pickupCash','0')::numeric<>0
     or coalesce(b.payload->>'deposit','0')::numeric<>0 or not public.technestus_reservation_can_remove(p_id)
    then raise exception 'Only unpaid bookings without customer links, quotations or a recorded sale can be deleted'; end if;

  update public.technestus_reservations
     set stage='cancelled',removed_at=now(),version=b.version+1,updated_by=actor,updated_at=now()
     where id=p_id;
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
     values(actor,'reservations',p_id::text,'delete',b.payload||jsonb_build_object('stage',b.stage),
       jsonb_build_object('stage','cancelled','removed',true,'version',b.version+1));
  return jsonb_build_object('status','ok','version',b.version+1);
end;
$$;

create or replace function public.technestus_reservations_read_without_deposits()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare can_remove boolean;
begin
  if auth.uid() is null or public.can_module('sales',false) is distinct from true then raise exception 'Not authorized'; end if;
  can_remove:=public.is_admin() is true and public.can_module('sales',true) is true;
  return jsonb_build_object(
    'bookings',coalesce((
        select jsonb_agg(
          r.payload || jsonb_build_object('id',r.id::text,'stage',r.stage,'version',r.version,
            'actualDate',r.pickup_date,'saleId',r.sale_id,'updatedAt',r.updated_at,
            'canRemove',case when can_remove and r.stage in ('open','cancelled') and r.sale_id is null
              and r.pickup_date is null and not (r.payload ? 'posted')
              and coalesce(r.payload->>'pickupCash','0')::numeric=0 and coalesce(r.payload->>'deposit','0')::numeric=0
              then public.technestus_reservation_can_remove(r.id) else false end,
            'updatedBy',coalesce(nullif(p.full_name,''),p.role,'Former user'))
          order by r.updated_at desc,r.id desc)
        from (select * from public.technestus_reservations where stage='open' and removed_at is null
              union all
              (select * from public.technestus_reservations where stage<>'open' and removed_at is null
                order by updated_at desc,id desc limit 100)) r
        left join public.profiles p on p.id=r.updated_by
      ),'[]'::jsonb),
    'stock',coalesce((
        select jsonb_agg(jsonb_build_object('key',record_id,'label',coalesce(nullif(payload->>'batch',''),'Bird batch '||record_id),
          'breed',payload->>'breed','hatchDate',payload->>'hatchDate','quantity',(payload->>'quantity')::integer) order by payload->>'batch',record_id)
        from public.app_records where public.can_module('birds',false) and module='birds' and not deleted and (payload->>'quantity') ~ '^[0-9]{1,7}$'
      ),'[]'::jsonb)
  );
end;
$$;

revoke all on function public.technestus_reservation_can_remove(bigint),
  public.technestus_reservations_read_without_deposits(),public.technestus_remove_reservation(bigint,integer)
  from public,anon,authenticated;
grant execute on function public.technestus_remove_reservation(bigint,integer) to authenticated;
notify pgrst, 'reload schema';

commit;
