-- The security rules (RLS) already block these through the API, but the database role still had the
-- privileges. Remove what the app never needs, so a mistake in a rule cannot become a hole.
revoke truncate, trigger, references on all tables in schema public from authenticated, anon;

-- profiles: the browser may only READ rows and change its own must_change flag.
-- Creating and deleting accounts is done by the admin-accounts Edge Function (service role).
revoke insert, delete on public.profiles from authenticated, anon;
