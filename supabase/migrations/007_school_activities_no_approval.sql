-- Remove the approval workflow. Students enter their own hours and entries count
-- immediately (total still capped at 50 in the app). Existing rows are kept.

alter table public.school_activities alter column status set default 'Approved';
update public.school_activities set status = 'Approved' where status is distinct from 'Approved';

drop policy if exists activities_insert on public.school_activities;
drop policy if exists activities_update on public.school_activities;
drop policy if exists activities_delete on public.school_activities;

-- Students manage their own entries; admins can manage everything.
create policy activities_insert on public.school_activities for insert to authenticated
  with check (
    (select private.is_admin())
    or (
      student_id = (select private.my_student_id())
      and btrim(proof_path) <> ''
    )
  );

create policy activities_update on public.school_activities for update to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()))
  with check ((select private.is_admin()) or student_id = (select private.my_student_id()));

create policy activities_delete on public.school_activities for delete to authenticated
  using ((select private.is_admin()) or student_id = (select private.my_student_id()));
