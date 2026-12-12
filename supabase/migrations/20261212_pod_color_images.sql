-- Photo du produit dans chaque couleur (produits Dprinting) : { "#rrggbb": "url" }.
alter table public.products add column if not exists color_images jsonb;
