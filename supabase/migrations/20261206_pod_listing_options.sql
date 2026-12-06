-- NON APPLIQUÉE. Tailles proposées sur les produits à impression à la demande (liste séparée par des virgules, ex. « S,M,L »).
alter table public.products add column if not exists tailles text;
