-- The parts of a Supabase project that the migrations and the security tests rely on. For PGlite and
-- for the throwaway databases in CI, never for a real project.
do $$
declare
  name text;
begin
  -- Roles belong to the whole server, so another test database may have created them already.
  foreach name in array array['anon', 'authenticated', 'supabase_auth_admin'] loop
    if not exists (select from pg_roles where rolname = name) then
      execute format('create role %I', name);
    end if;
  end loop;
end $$;
create schema auth authorization supabase_auth_admin;
create table auth.users (id uuid primary key);
alter table auth.users owner to supabase_auth_admin;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
