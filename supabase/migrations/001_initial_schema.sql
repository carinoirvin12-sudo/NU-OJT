-- OJT Tracker: initial schema
-- Tables, row level security (RLS), and private storage for 2x2 photos.
-- Roles: 'admin' (can do everything) and 'student' (reads own data, edits own application form).

create schema if not exists private;

-- ---------- tables ----------

create table public.students (
  id uuid primary key default gen_random_uuid(),
  student_no text not null unique,
  name text not null,
  section text,
  company text not null default '',
  required_hours numeric not null default 0 check (required_hours >= 0),
  sort_order integer, -- position in the Excel sheet
  created_at timestamptz not null default now()
);
create index students_section_idx on public.students (section, sort_order);

-- One row per login. Usernames are turned into a fake email for Supabase Auth.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'student')),
  username text not null unique,
  student_id uuid unique references public.students (id) on delete cascade,
  must_change boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_role_matches_student check (
    (role = 'student' and student_id is not null) or (role = 'admin' and student_id is null)
  )
);

create table public.dtr_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  week_no integer not null check (week_no >= 1),
  total_hours numeric not null check (total_hours > 0 and total_hours <= 168),
  date_recorded date,
  period_start date,
  period_end date,
  created_at timestamptz not null default now(),
  unique (student_id, week_no),
  check ((period_start is null) = (period_end is null)),
  check (period_end is null or period_end >= period_start)
);

create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  week_no integer not null check (week_no >= 1),
  submitted_on date,
  week_start date,
  week_end date,
  accomplishments text not null default '',
  created_at timestamptz not null default now(),
  unique (student_id, week_no)
);

create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  milestone integer not null check (milestone > 0), -- 150, 350 hrs
  week_no integer,
  evaluated_on date not null default current_date,
  created_at timestamptz not null default now(),
  unique (student_id, milestone)
);

create table public.mou (
  student_id uuid primary key references public.students (id) on delete cascade,
  status text not null default 'For signature'
    check (status in ('For signature', 'Signed and printed', 'Notarized')),
  updated_on date not null default current_date
);

-- The whole form is kept as JSON so the form can change without changing the database.
create table public.applications (
  student_id uuid primary key references public.students (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  photo_path text, -- file in the private "application-photos" bucket
  updated_at timestamptz not null default now()
);

-- Small shared settings, e.g. how many extra week columns the admin added.
create table public.app_settings (
  key text primary key,
  value jsonb not null
);

-- ---------- helper functions (kept in a private schema, not callable from the API) ----------

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'
  )
$$;

create function private.my_student_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select student_id from public.profiles where id = (select auth.uid())
$$;

revoke all on function private.is_admin() from public, anon;
revoke all on function private.my_student_id() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.my_student_id() to authenticated;

-- ---------- row level security ----------

alter table public.students enable row level security;
alter table public.profiles enable row level security;
alter table public.dtr_records enable row level security;
alter table public.weekly_reports enable row level security;
alter table public.evaluations enable row level security;
alter table public.mou enable row level security;
alter table public.applications enable row level security;
alter table public.app_settings enable row level security;

-- Not signed in = no access at all.
revoke all on all tables in schema public from anon;

-- students: admin sees all, a student sees only their own row.
create policy students_select on public.students for select to authenticated
  using ((select private.is_admin()) or id = (select private.my_student_id()));
create policy students_insert on public.students for insert to authenticated
  with check ((select private.is_admin()));
create policy students_update on public.students for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy students_delete on public.students for delete to authenticated
  using ((select private.is_admin()));

-- profiles: you can read your own row, the admin reads all. Only must_change can be changed by you.
create policy profiles_select on public.profiles for select to authenticated
  using ((select private.is_admin()) or id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke update on public.profiles from authenticated;
grant update (must_change) on public.profiles to authenticated;
-- (Creating and deleting accounts is done by an admin-only Edge Function, never from the browser.)

-- dtr_records, weekly_reports, evaluations, mou: students read their own, only the admin writes.
create policy dtr_select on public.dtr_records for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy dtr_insert on public.dtr_records for insert to authenticated
  with check ((select private.is_admin()));
create policy dtr_update on public.dtr_records for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy dtr_delete on public.dtr_records for delete to authenticated
  using ((select private.is_admin()));

create policy reports_select on public.weekly_reports for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy reports_insert on public.weekly_reports for insert to authenticated
  with check ((select private.is_admin()));
create policy reports_update on public.weekly_reports for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy reports_delete on public.weekly_reports for delete to authenticated
  using ((select private.is_admin()));

create policy evaluations_select on public.evaluations for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy evaluations_insert on public.evaluations for insert to authenticated
  with check ((select private.is_admin()));
create policy evaluations_update on public.evaluations for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy evaluations_delete on public.evaluations for delete to authenticated
  using ((select private.is_admin()));

create policy mou_select on public.mou for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy mou_insert on public.mou for insert to authenticated
  with check ((select private.is_admin()));
create policy mou_update on public.mou for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy mou_delete on public.mou for delete to authenticated
  using ((select private.is_admin()));

-- applications: a student reads and writes only their own form. The admin can read and change all.
create policy applications_select on public.applications for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy applications_insert on public.applications for insert to authenticated
  with check ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy applications_update on public.applications for update to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()))
  with check ((select private.is_admin()) or student_id = (select private.my_student_id()));
create policy applications_delete on public.applications for delete to authenticated
  using ((select private.is_admin()));

-- app_settings: everyone signed in can read, only the admin changes.
create policy settings_select on public.app_settings for select to authenticated using (true);
create policy settings_insert on public.app_settings for insert to authenticated
  with check ((select private.is_admin()));
create policy settings_update on public.app_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy settings_delete on public.app_settings for delete to authenticated
  using ((select private.is_admin()));

-- ---------- private storage for the 2x2 photos ----------
-- File path is "<student id>/photo.jpg", so the first folder tells whose photo it is.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-photos', 'application-photos', false, 1048576,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy photos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'application-photos'
    and ((select private.is_admin())
         or (storage.foldername(name))[1] = (select private.my_student_id())::text)
  );
create policy photos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'application-photos'
    and ((select private.is_admin())
         or (storage.foldername(name))[1] = (select private.my_student_id())::text)
  );
create policy photos_update on storage.objects for update to authenticated
  using (
    bucket_id = 'application-photos'
    and ((select private.is_admin())
         or (storage.foldername(name))[1] = (select private.my_student_id())::text)
  )
  with check (
    bucket_id = 'application-photos'
    and ((select private.is_admin())
         or (storage.foldername(name))[1] = (select private.my_student_id())::text)
  );
create policy photos_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-photos'
    and ((select private.is_admin())
         or (storage.foldername(name))[1] = (select private.my_student_id())::text)
  );
