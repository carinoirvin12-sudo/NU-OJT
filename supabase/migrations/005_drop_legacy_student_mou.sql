-- The per-student MOU table was replaced by public.company_mou (migration 004).
-- It is empty and no longer read or written by the app.

drop table if exists public.mou;
