-- Visites de produits : compteurs par jour et par département, SANS identité (ni compte, ni adresse réseau, ni position exacte).
create table if not exists public.product_views_daily (
  product_id  uuid    not null,
  vendor_id   uuid    not null,
  day         date    not null default ((now() at time zone 'America/Port-au-Prince')::date),
  departement text    not null default '',
  views       integer not null default 0 check (views >= 0),
  primary key (product_id, day, departement)
);
create index if not exists product_views_vendor_day_idx on public.product_views_daily (vendor_id, day);

alter table public.product_views_daily enable row level security;
drop policy if exists "Le vendeur voit les visites de ses produits" on public.product_views_daily;
create policy "Le vendeur voit les visites de ses produits" on public.product_views_daily for select using (vendor_id = auth.uid());
revoke all on public.product_views_daily from anon;
revoke insert, update, delete on public.product_views_daily from authenticated;

-- Seul le serveur incrémente (clé service). Une ligne par produit, jour et département.
create or replace function public.track_product_view(p_product uuid, p_vendor uuid, p_dep text)
returns void language sql security definer set search_path = public as $$
  insert into public.product_views_daily (product_id, vendor_id, day, departement, views)
  values (p_product, p_vendor, (now() at time zone 'America/Port-au-Prince')::date, coalesce(p_dep, ''), 1)
  on conflict (product_id, day, departement) do update set views = public.product_views_daily.views + 1;
$$;
revoke all on function public.track_product_view(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.track_product_view(uuid, uuid, text) to service_role;
