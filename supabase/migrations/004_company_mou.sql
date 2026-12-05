-- The MOU is with the company, not with each intern. One row per company holds the
-- address/contact details and the signature/notarization status shared by every
-- student assigned to that company.
--
-- company_key is the company name lower-cased, trimmed and with single spaces, so
-- "Acme  Corp" and "acme corp" are the same company.
--
-- The old per-student public.mou table is left in place for now so the currently
-- deployed app keeps working until this version is live. It is dropped afterwards.

create table public.company_mou (
  company_key text primary key,
  address text not null default '',
  contact_person text not null default '',
  contact_number text not null default '',
  contact_email text not null default '',
  status text not null default 'For signature'
    check (status in ('For signature', 'Signed and printed', 'Notarized')),
  updated_on date not null default current_date,
  created_at timestamptz not null default now()
);

alter table public.company_mou enable row level security;

revoke all on public.company_mou from anon;
grant select, insert, update, delete on public.company_mou to authenticated;
revoke truncate, trigger, references on public.company_mou from authenticated, anon;

-- The company of the signed-in student, in the same normalized form as company_key.
create function private.my_company_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(s.company, ''), E' \t\n\r\f\v'), '[[:space:]]+', ' ', 'g'))
  from public.students s
  where s.id = (select private.my_student_id())
$$;

revoke all on function private.my_company_key() from public, anon;
grant execute on function private.my_company_key() to authenticated;

-- A student may read only their own company's row (their own status).
-- The admin reads and writes every row.
create policy company_mou_select on public.company_mou for select to authenticated
  using ((select private.is_admin()) or company_key = (select private.my_company_key()));
create policy company_mou_insert on public.company_mou for insert to authenticated
  with check ((select private.is_admin()));
create policy company_mou_update on public.company_mou for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy company_mou_delete on public.company_mou for delete to authenticated
  using ((select private.is_admin()));
