-- Reversão da migration 20261211140000_leitura_por_papel_cadastro.sql.
-- Rodar pela CLI (não passa pelo gate):
--   npx supabase@2.117.0 db query --linked -f docs/db/reversao_leitura_por_papel_cadastro.sql
--   npx supabase@2.117.0 migration repair --status reverted 20261211140000 --linked
begin;
set local lock_timeout = '5s';

alter table public.user_roles drop constraint if exists user_roles_role_no_teacher;

create or replace view public.teachers_directory as
  select id, school_id, full_name, status
    from public.teachers
   where ((school_id = public.get_user_school_id()) or public.is_master_admin())
     and (select public.mfa_gate_ok());

drop policy if exists email_outbox_select on public.email_outbox;
create policy email_outbox_select on public.email_outbox for select to authenticated
  using ((user_id = auth.uid() and school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists notification_settings_select on public.notification_settings;
create policy notification_settings_select on public.notification_settings for select to authenticated
  using ((user_id = auth.uid() and school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists notification_preferences_select on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using ((user_id = auth.uid() and school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using ((user_id = auth.uid() and school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists enrollments_select on public.enrollments;
create policy enrollments_select on public.enrollments for select
  using (student_id in (select s.id from public.students s where s.school_id = public.get_user_school_id())
         or public.is_master_admin());

drop policy if exists class_teachers_select on public.class_teachers;
create policy class_teachers_select on public.class_teachers for select
  using (school_id = public.get_user_school_id() or public.is_master_admin());

drop policy if exists classes_select on public.classes;
create policy classes_select on public.classes for select
  using (school_id = public.get_user_school_id() or public.is_master_admin());

drop policy if exists students_select on public.students;
create policy students_select on public.students for select
  using (school_id = public.get_user_school_id() or public.is_master_admin());

commit;
