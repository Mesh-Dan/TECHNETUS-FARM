create table public.technestus_sacco_reviews (
 owner_id uuid primary key references auth.users(id),
 revision integer not null default 1,
 body jsonb not null check(jsonb_typeof(body)='object')
);
alter table public.technestus_sacco_reviews enable row level security;
revoke all on public.technestus_sacco_reviews from public,anon,authenticated;
grant select,insert,update on public.technestus_sacco_reviews to authenticated;
create policy sacco_personal on public.technestus_sacco_reviews for all to authenticated
using (owner_id=(select auth.uid()) and (select public.is_super_admin()))
with check (owner_id=(select auth.uid()) and (select public.is_super_admin()));