-- NON APPLIQUÉE. Codes à usage unique du flux « Se connecter avec Vendza » (Sellerex ↔ partenaires comme Dprinting).
-- Seul le serveur (clé de service) lit et écrit ici ; le navigateur n'a aucun accès. Seul le hachage du code est conservé.
create table if not exists public.sellerex_oauth_codes (
  code_hash      text primary key,
  client_id      text not null,
  vendor_id      uuid not null references auth.users(id) on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null,
  expires_at     timestamptz not null,
  used_at        timestamptz,
  created_at     timestamptz not null default now()
);
alter table public.sellerex_oauth_codes enable row level security;
revoke all on public.sellerex_oauth_codes from anon, authenticated;
create index if not exists sellerex_oauth_codes_expires_idx on public.sellerex_oauth_codes (expires_at);
