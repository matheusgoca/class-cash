-- Reversão de supabase/migrations/20261210120000_criar_escola_no_servidor.sql.
-- Volta ao estado anterior (criação de escola feita pelo cliente). Só usar junto com a volta do front anterior:
-- o front novo chama a RPC removida aqui. Não apaga escolas, vínculos nem convites já gravados.
-- Rodar o arquivo inteiro de uma vez (uma transação). Não remove a linha do histórico de migrations: depois, marcar com
--   supabase migration repair --status reverted 20261210120000


create or replace function public.ensure_owner_is_admin()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.user_roles (user_id, role)
  values (new.owner_user_id, 'admin'::app_role)
  on conflict (user_id) do update
    set role = 'admin'::app_role
    where public.user_roles.role <> 'admin'::app_role;
  return new;
end;
$$;

drop policy if exists schools_insert on public.schools;
create policy schools_insert on public.schools
  for insert to public
  with check (owner_user_id = auth.uid());

drop function if exists public.create_school_from_invite(text, text[]);

