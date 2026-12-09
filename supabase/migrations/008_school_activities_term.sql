-- School activities belong to a term (1-based). Each term has its own 50-hour
-- requirement, so Term 2 starts fresh at 0 while Term 1 stays viewable.
alter table public.school_activities
  add column if not exists term integer not null default 1;

comment on column public.school_activities.term is
  'Term number (1-based). Each term has its own 50-hour school-activity requirement.';
