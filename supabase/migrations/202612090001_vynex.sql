begin;
create schema if not exists vynex;
revoke all on schema vynex from public, anon, authenticated;

create table vynex.records (
  id bigint generated always as identity primary key,
  module text not null,
  code text not null check (length(code) between 1 and 80),
  name text not null check (length(name) between 1 and 160),
  status text not null check (status in ('active', 'inactive')),
  details jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create unique index records_code on vynex.records (module, lower(code));
create index records_pages on vynex.records (module, id desc);
create index records_status_pages on vynex.records (module, status, id desc);
create index records_recent on vynex.records (module, updated_at desc, id desc);
create unique index user_auth_id on vynex.records ((details->>'auth_id')) where module = 'users';
create unique index user_role_pair on vynex.records ((details->>'user'), (details->>'role')) where module = 'user-roles';
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
set local search_path = pg_catalog, extensions, public;
create index records_search on vynex.records using gin ((lower(name || ' ' || code)) gin_trgm_ops);

create table vynex.links (
  source_id bigint not null references vynex.records on delete cascade,
  field text not null,
  target_id bigint not null references vynex.records on delete restrict,
  primary key (source_id, field)
);
create index links_target on vynex.links (target_id);

create table vynex.daily_totals (
  module text not null,
  day date not null,
  status text not null,
  total bigint not null,
  primary key (module, day, status)
);

create function vynex.update_totals() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then
    update vynex.daily_totals set total = total - 1
      where module = old.module and day = (old.updated_at at time zone 'Asia/Kolkata')::date and status = old.status;
  end if;
  if tg_op <> 'DELETE' then
    insert into vynex.daily_totals values (new.module, (new.updated_at at time zone 'Asia/Kolkata')::date, new.status, 1)
      on conflict (module, day, status) do update set total = vynex.daily_totals.total + 1;
  end if;
  return null;
end;
$$;
create trigger records_totals after insert or update or delete on vynex.records
for each row execute function vynex.update_totals();
commit;


