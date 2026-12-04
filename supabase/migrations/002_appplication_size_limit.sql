-- Keep a single application form from growing without limit.
-- Photos now live in the private "application-photos" Storage bucket, so the
-- JSON form itself should stay small.
--
-- NOT VALID skips existing rows (older forms may still embed a base64 photo)
-- while still enforcing the limit on every new insert and update.

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'applications_data_size'
  ) then
    alter table public.applications
      add constraint applications_data_size
      check (octet_length(data::text) <= 1048576) not valid;
  end if;
end
$$;
