-- NON APPLIQUÉE. (1) Vendeurs ayant autorisé un partenaire (affiche « Connecté » sur Sellerex). (2) Signalements de produits.
create table if not exists public.sellerex_partner_links (
  vendor_id    uuid not null references auth.users(id) on delete cascade,
  client_id    text not null,
  connected_at timestamptz not null default now(),
  primary key (vendor_id, client_id)
);
alter table public.sellerex_partner_links enable row level security;
revoke all on public.sellerex_partner_links from anon, authenticated;

create table if not exists public.product_reports (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason      text not null,
  details     text,
  status      text not null default 'nouveau',
  created_at  timestamptz not null default now(),
  unique (product_id, reporter_id)
);
alter table public.product_reports enable row level security;
revoke all on public.product_reports from anon, authenticated;
