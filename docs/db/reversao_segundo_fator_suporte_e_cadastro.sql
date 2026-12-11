-- Reversão da migration 20261211130000. Roda pela CLI (papel postgres, que não passa pelo RLS nem pelo gate):
--   npx supabase db query --linked -f docs/db/reversao_segundo_fator_suporte_e_cadastro.sql
--   npx supabase migration repair --status reverted 20261211130000 --linked
-- Definições anteriores copiadas de produção.

begin;

create or replace function public.is_master_admin()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = auth.uid()
    AND is_master_admin = true
  );
$function$;

do $$
declare t text;
begin
  foreach t in array array['schools', 'user_roles', 'invitations', 'profiles', 'debug_reports'] loop
    execute format('drop policy if exists mfa_gate_insert on public.%I', t);
    execute format('drop policy if exists mfa_gate_update on public.%I', t);
    execute format('drop policy if exists mfa_gate_delete on public.%I', t);
  end loop;
end $$;

drop policy "Master admin can view debug reports" on public.debug_reports;
create policy "Master admin can view debug reports" on public.debug_reports
  for select using (exists (select 1 from public.profiles
                             where profiles.user_id = auth.uid() and profiles.is_master_admin = true));

drop policy "Master admin can update debug reports" on public.debug_reports;
create policy "Master admin can update debug reports" on public.debug_reports
  for update using (exists (select 1 from public.profiles
                             where profiles.user_id = auth.uid() and profiles.is_master_admin = true))
  with check (exists (select 1 from public.profiles
                       where profiles.user_id = auth.uid() and profiles.is_master_admin = true));

drop policy "Admin and financial can submit debug reports" on public.debug_reports;
create policy "Admin and financial can submit debug reports" on public.debug_reports
  for insert with check (
    user_id = auth.uid()
    and ((school_id = public.get_user_school_id() and public.get_current_user_role() = any (array['admin', 'financial']))
         or exists (select 1 from public.profiles
                     where profiles.user_id = auth.uid() and profiles.is_master_admin = true))
  );

drop policy "Master admin can read debug attachments" on storage.objects;
create policy "Master admin can read debug attachments" on storage.objects
  for select using (bucket_id = 'debug-reports' and exists (select 1 from public.profiles
                     where profiles.user_id = auth.uid() and profiles.is_master_admin = true));

drop policy "Master admin can delete debug attachments" on storage.objects;
create policy "Master admin can delete debug attachments" on storage.objects
  for delete using (bucket_id = 'debug-reports' and exists (select 1 from public.profiles
                     where profiles.user_id = auth.uid() and profiles.is_master_admin = true));

drop policy "Users can upload their own school's debug attachments" on storage.objects;
create policy "Users can upload their own school's debug attachments" on storage.objects
  for insert with check (
    bucket_id = 'debug-reports'
    and ((storage.foldername(name))[1] = public.get_user_school_id()::text
         or exists (select 1 from public.profiles
                     where profiles.user_id = auth.uid() and profiles.is_master_admin = true))
  );

commit;
