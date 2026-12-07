-- School activities: a student uploads an activity with a proof photo/PDF.
-- One attendance = 8 hours, the requirement is a fixed 50 hours per student,
-- and only an approved entry counts. These hours are kept apart from DTR hours.

create table public.school_activities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  activity_date date not null,
  hours numeric not null default 8 check (hours > 0 and hours <= 24),
  proof_path text not null,
  proof_name text not null default '',
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected')),
  reviewed_on date,
  rejection_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index school_activities_student_idx on public.school_activities (student_id, activity_date desc);
create index school_activities_status_idx on public.school_activities (status);

alter table public.school_activities enable row level security;

revoke all on public.school_activities from anon;
grant select, insert, update, delete on public.school_activities to authenticated;
revoke truncate, trigger, references on public.school_activities from authenticated, anon;

-- Admins see and change everything. A student sees only their own entries and
-- may add, edit, or remove entries that are Pending or Rejected — never one an
-- admin already approved, and never by setting the status to Approved.
create policy activities_select on public.school_activities for select to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));

create policy activities_insert on public.school_activities for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      student_id = (select private.my_student_id())
      and status = 'Pending'
      and btrim(proof_path) <> ''
    )
  );

create policy activities_update on public.school_activities for update to authenticated
  using (
    (select private.is_admin())
    or (
      student_id = (select private.my_student_id())
      and status in ('Pending', 'Rejected')
    )
  )
  with check (
    (select private.is_admin())
    or (
      student_id = (select private.my_student_id())
      and status = 'Pending'
    )
  );

create policy activities_delete on public.school_activities for delete to authenticated
  using (
    (select private.is_admin())
    or (
      student_id = (select private.my_student_id())
      and status in ('Pending', 'Rejected')
    )
  );

-- Private bucket for the proof photos/PDFs. Path is "<student id>/<random>.<ext>".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'activity-proofs', 'activity-proofs', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;

create policy activity_proofs_select on storage.objects for select to authenticated
  using (
    bucket_id = 'activity-proofs'
    and (
      (select private.is_admin())
      or (storage.foldername(name))[1] = (select private.my_student_id())::text
    )
  );

create policy activity_proofs_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'activity-proofs'
    and (
      (select private.is_admin())
      or (storage.foldername(name))[1] = (select private.my_student_id())::text
    )
  );

create policy activity_proofs_update on storage.objects for update to authenticated
  using (
    bucket_id = 'activity-proofs'
    and (
      (select private.is_admin())
      or (storage.foldername(name))[1] = (select private.my_student_id())::text
    )
  )
  with check (
    bucket_id = 'activity-proofs'
    and (
      (select private.is_admin())
      or (storage.foldername(name))[1] = (select private.my_student_id())::text
    )
  );

create policy activity_proofs_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'activity-proofs'
    and (
      (select private.is_admin())
      or (storage.foldername(name))[1] = (select private.my_student_id())::text
    )
  );
