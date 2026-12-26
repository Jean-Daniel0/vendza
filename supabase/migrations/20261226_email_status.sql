-- Dit si une adresse e-mail a déjà un compte (none / unconfirmed / confirmed). Réservé au serveur (service_role).
create or replace function public.email_status(p_email text)
returns text
language sql
security definer
set search_path = auth, public
as $$
  select case when u.id is null then 'none' when u.email_confirmed_at is null then 'unconfirmed' else 'confirmed' end
  from (select 1) x
  left join auth.users u on lower(u.email) = lower(p_email)
  limit 1
$$;
revoke all on function public.email_status(text) from public, anon, authenticated;
grant execute on function public.email_status(text) to service_role;
