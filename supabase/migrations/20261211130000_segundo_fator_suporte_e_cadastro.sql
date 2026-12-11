-- Segundo fator para os poderes da conta de suporte e para a escrita nas tabelas de cadastro.
-- Reversão: docs/db/reversao_segundo_fator_suporte_e_cadastro.sql. Matriz: supabase/tests/segundo_fator_cadastro_matrix.sql.
-- mfa_gate_ok(), assert_mfa_gate() e as policies mfa_gate existentes não mudam.

set lock_timeout = '5s';

-- 1. Poderes de suporte só valem em sessão aal2. As policies, funções e gatilhos que chamam esta função não mudam.
--    Quem precisa saber que a CONTA é de suporte (gate, carência, tela) lê profiles.is_master_admin.
create or replace function public.is_master_admin()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
     and exists (select 1 from public.profiles where user_id = auth.uid() and is_master_admin = true);
$function$;

-- 2. Escrita nas tabelas de cadastro passa pelo mesmo gate já usado nas tabelas de dados. A leitura continua livre
--    (login, desafio do código e ativação dependem dela).
do $$
declare t text;
begin
  foreach t in array array['schools', 'user_roles', 'invitations', 'profiles', 'debug_reports'] loop
    execute format('drop policy if exists mfa_gate_insert on public.%I', t);
    execute format('drop policy if exists mfa_gate_update on public.%I', t);
    execute format('drop policy if exists mfa_gate_delete on public.%I', t);
    execute format('create policy mfa_gate_insert on public.%I as restrictive for insert to authenticated
                      with check ((select public.mfa_gate_ok()))', t);
    execute format('create policy mfa_gate_update on public.%I as restrictive for update to authenticated
                      using ((select public.mfa_gate_ok())) with check ((select public.mfa_gate_ok()))', t);
    execute format('create policy mfa_gate_delete on public.%I as restrictive for delete to authenticated
                      using ((select public.mfa_gate_ok()))', t);
  end loop;
end $$;

-- 3. Relatórios de bug e anexos: passam a usar a função (antes liam a coluna direto).
drop policy "Master admin can view debug reports" on public.debug_reports;
create policy "Master admin can view debug reports" on public.debug_reports
  for select using (public.is_master_admin());

drop policy "Master admin can update debug reports" on public.debug_reports;
create policy "Master admin can update debug reports" on public.debug_reports
  for update using (public.is_master_admin()) with check (public.is_master_admin());

drop policy "Admin and financial can submit debug reports" on public.debug_reports;
create policy "Admin and financial can submit debug reports" on public.debug_reports
  for insert with check (
    user_id = auth.uid()
    and ((school_id = public.get_user_school_id() and public.get_current_user_role() = any (array['admin', 'financial']))
         or public.is_master_admin())
  );

drop policy "Master admin can read debug attachments" on storage.objects;
create policy "Master admin can read debug attachments" on storage.objects
  for select using (bucket_id = 'debug-reports' and public.is_master_admin());

drop policy "Master admin can delete debug attachments" on storage.objects;
create policy "Master admin can delete debug attachments" on storage.objects
  for delete using (bucket_id = 'debug-reports' and public.is_master_admin());

drop policy "Users can upload their own school's debug attachments" on storage.objects;
create policy "Users can upload their own school's debug attachments" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'debug-reports'
    and (select public.mfa_gate_ok())
    and ((storage.foldername(name))[1] = public.get_user_school_id()::text or public.is_master_admin())
  );
