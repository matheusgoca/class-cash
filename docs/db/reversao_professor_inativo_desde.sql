-- Reversão da migration 20261206120000_professor_inativo_desde.sql.
-- ATENÇÃO: apagar a coluna perde as datas de inativação já gravadas. Reverter o front antes (ele chama get_payroll_by_month).
drop trigger if exists teachers_inactive_since on public.teachers;
drop function if exists public.teachers_inactive_since_fn();
drop function if exists public.get_payroll_by_month(uuid, date, date);
drop function if exists public.teacher_in_payroll(text, date, date);
drop function if exists public.today_sp(timestamptz);
alter table public.teachers drop column if exists inactive_since;
