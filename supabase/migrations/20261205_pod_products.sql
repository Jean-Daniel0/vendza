-- NON APPLIQUÉE. Produits à impression à la demande publiés automatiquement depuis un partenaire (Dprinting).
-- pod_provider + pod_listing_id identifient le produit côté partenaire (pas de doublon si le message est renvoyé).
-- pod_cost : coût de fabrication (HTG) chez le partenaire, lisible uniquement par le serveur pour calculer les parts.
alter table public.products add column if not exists pod_provider text;
alter table public.products add column if not exists pod_listing_id text;
alter table public.products add column if not exists pod_cost numeric;
create unique index if not exists products_pod_unique on public.products (pod_provider, pod_listing_id) where pod_provider is not null;

-- Commandes déjà transmises au partenaire (une seule fois par commande, même si le serveur redémarre).
create table if not exists public.pod_dispatches (
  order_id          uuid primary key references public.orders(id) on delete cascade,
  provider          text not null,
  external_order_id text,
  status            text not null default 'sent',
  created_at        timestamptz not null default now()
);
alter table public.pod_dispatches enable row level security;
revoke all on public.pod_dispatches from anon, authenticated;
