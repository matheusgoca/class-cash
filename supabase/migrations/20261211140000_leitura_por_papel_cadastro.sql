-- Leitura por papel nas tabelas de cadastro e nas notificações, e o papel "teacher" fora de user_roles.
-- Reversão: docs/db/reversao_leitura_por_papel_cadastro.sql. Matriz: supabase/tests/leitura_por_papel_cadastro_matrix.sql.
-- O gate de 2FA (policies mfa_gate, assert_mfa_gate) e is_master_admin() não mudam; a escrita nestas tabelas também não.

set lock_timeout = '5s';

-- 1. Alunos, turmas, vínculos professor–turma e matrículas: escola E papel (admin ou financeiro), como contratos e mensalidades.
drop policy if exists students_select on public.students;
create policy students_select on public.students for select
  using (
    (school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

drop policy if exists classes_select on public.classes;
create policy classes_select on public.classes for select
  using (
    (school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

drop policy if exists class_teachers_select on public.class_teachers;
create policy class_teachers_select on public.class_teachers for select
  using (
    (school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

drop policy if exists enrollments_select on public.enrollments;
create policy enrollments_select on public.enrollments for select
  using (
    (student_id in (select s.id from public.students s where s.school_id = public.get_user_school_id())
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

-- 2. Notificações e preferências: a própria linha, na escola de casa, e com papel.
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (
    (user_id = auth.uid() and school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

drop policy if exists notification_preferences_select on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (
    (user_id = auth.uid() and school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

drop policy if exists notification_settings_select on public.notification_settings;
create policy notification_settings_select on public.notification_settings for select to authenticated
  using (
    (user_id = auth.uid() and school_id = public.get_user_school_id()
      and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
    or public.is_master_admin()
  );

-- 3. Fila de e-mails: só a conta de suporte (aal2) lê; o app e as funções de envio usam RPC ou service role.
drop policy if exists email_outbox_select on public.email_outbox;
create policy email_outbox_select on public.email_outbox for select to authenticated
  using (public.is_master_admin());

-- 4. Diretório de professores: mesmo filtro das tabelas de leitura (colunas e grants iguais; mantém o gate de 2FA).
create or replace view public.teachers_directory as
  select id, school_id, full_name, status
    from public.teachers
   where (
           (school_id = public.get_user_school_id()
             and coalesce(public.get_current_user_role() = any (array['admin', 'financial']), false))
           or public.is_master_admin()
         )
     and (select public.mfa_gate_ok());

-- 5. O papel "teacher" continua no enum, mas não pode mais ser gravado em user_roles (nenhuma conta o usa).
alter table public.user_roles
  add constraint user_roles_role_no_teacher check (role <> 'teacher'::public.app_role);
