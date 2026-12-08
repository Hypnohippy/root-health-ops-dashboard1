-- Additive, server-only external presentation delivery. No existing resource access changes.
-- Fail closed before creating anything when a same-named object or an incompatible
-- dependency already exists. Existing private artwork buckets are left untouched;
-- existing public or name-conflicting buckets must be inspected before release.
do $preflight$
begin
  if to_regclass('public.external_presentation_deliveries') is not null
    or to_regclass('public.external_presentation_capabilities') is not null
    or to_regclass('public.external_presentation_sessions') is not null then
    raise exception 'External presentation tables already exist; inspect their definitions before applying this migration';
  end if;

  if to_regprocedure('public.guard_external_presentation_snapshot()') is not null
    or to_regprocedure('public.redeem_external_presentation_capability(text,text,text)') is not null then
    raise exception 'External presentation functions already exist; inspect their definitions and privileges before applying this migration';
  end if;

  if to_regclass('public.external_presentation_one_active_source') is not null
    or to_regclass('public.external_presentation_expiry_idx') is not null
    or to_regclass('public.external_presentation_capability_lookup_idx') is not null
    or to_regclass('public.external_presentation_session_lookup_idx') is not null then
    raise exception 'External presentation index names already exist; inspect them before applying this migration';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_class rel
    join pg_catalog.pg_namespace ns on ns.oid = rel.relnamespace
    join pg_catalog.pg_attribute attr on attr.attrelid = rel.oid
    where ns.nspname = 'public' and rel.relname = 'organisations'
      and rel.relkind in ('r', 'p') and attr.attname = 'id'
      and attr.atttypid = 'uuid'::regtype and attr.attnum > 0 and not attr.attisdropped
      and exists (
        select 1 from pg_catalog.pg_constraint con
        where con.conrelid = rel.oid and con.contype in ('p', 'u')
          and pg_catalog.cardinality(con.conkey) = 1 and con.conkey[1] = attr.attnum
      )
  ) or not exists (
    select 1
    from pg_catalog.pg_class rel
    join pg_catalog.pg_namespace ns on ns.oid = rel.relnamespace
    join pg_catalog.pg_attribute attr on attr.attrelid = rel.oid
    where ns.nspname = 'public' and rel.relname = 'resource_library'
      and rel.relkind in ('r', 'p') and attr.attname = 'id'
      and attr.atttypid = 'uuid'::regtype and attr.attnum > 0 and not attr.attisdropped
      and exists (
        select 1 from pg_catalog.pg_constraint con
        where con.conrelid = rel.oid and con.contype in ('p', 'u')
          and pg_catalog.cardinality(con.conkey) = 1 and con.conkey[1] = attr.attnum
      )
  ) then
    raise exception 'Expected public.organisations(id) and public.resource_library(id) UUID primary/unique keys were not found';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets'
      and column_name = 'id' and data_type = 'text'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets'
      and column_name = 'name' and data_type = 'text'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets'
      and column_name = 'public' and data_type = 'boolean'
  ) then
    raise exception 'Supabase Storage bucket schema is missing or incompatible';
  end if;

  if exists (
    select 1 from storage.buckets
    where (id = 'external-presentation-art'
        and (name <> 'external-presentation-art' or public is distinct from false))
       or (name = 'external-presentation-art' and id <> 'external-presentation-art')
  ) then
    raise exception 'The external-presentation-art bucket already exists with unexpected identity or public visibility; inspect contents and consumers before release';
  end if;
end;
$preflight$;

create table public.external_presentation_deliveries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete restrict,
  source_resource_id uuid not null references public.resource_library(id) on delete restrict,
  created_by uuid not null,
  presenter_email text not null check (length(presenter_email) between 3 and 320),
  snapshot jsonb not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid,
  active boolean not null default true,
  current_slide_index integer not null default 0 check (current_slide_index >= 0),
  state_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (id, organisation_id)
);

create unique index external_presentation_one_active_source
  on public.external_presentation_deliveries(organisation_id, source_resource_id) where active;
create index external_presentation_expiry_idx
  on public.external_presentation_deliveries(expires_at) where revoked_at is null;

create table public.external_presentation_capabilities (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.external_presentation_deliveries(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  capability_type text not null check (capability_type in ('presenter_invite', 'audience_link')),
  expires_at timestamptz not null,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index external_presentation_capability_lookup_idx
  on public.external_presentation_capabilities(token_hash, capability_type);

create table public.external_presentation_sessions (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.external_presentation_deliveries(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  access_role text not null check (access_role in ('presenter', 'audience')),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index external_presentation_session_lookup_idx
  on public.external_presentation_sessions(token_hash, expires_at) where revoked_at is null;

alter table public.external_presentation_deliveries enable row level security;
alter table public.external_presentation_capabilities enable row level security;
alter table public.external_presentation_sessions enable row level security;
revoke all on public.external_presentation_deliveries, public.external_presentation_capabilities, public.external_presentation_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.external_presentation_deliveries, public.external_presentation_capabilities, public.external_presentation_sessions to service_role;

create or replace function public.guard_external_presentation_snapshot()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if new.organisation_id is distinct from old.organisation_id
    or new.source_resource_id is distinct from old.source_resource_id
    or new.created_by is distinct from old.created_by
    or new.presenter_email is distinct from old.presenter_email
    or new.snapshot is distinct from old.snapshot then
    raise exception 'External presentation snapshot is immutable';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_external_presentation_snapshot() from public, anon, authenticated;
create trigger external_presentation_snapshot_immutable
before update on public.external_presentation_deliveries
for each row execute function public.guard_external_presentation_snapshot();

-- Atomic one-time presenter redemption; audience links remain shareable for the same session.
create or replace function public.redeem_external_presentation_capability(
  p_capability_hash text,
  p_session_hash text,
  p_capability_type text
) returns table(delivery_id uuid, access_role text, expires_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_cap public.external_presentation_capabilities;
  v_delivery public.external_presentation_deliveries;
  v_role text;
begin
  if p_capability_type not in ('presenter_invite', 'audience_link')
    or p_capability_hash is null or p_session_hash is null
    or p_capability_hash !~ '^[a-f0-9]{64}$' or p_session_hash !~ '^[a-f0-9]{64}$' then
    return;
  end if;
  select * into v_cap from public.external_presentation_capabilities c
    where c.token_hash = p_capability_hash and c.capability_type = p_capability_type
      and c.revoked_at is null and c.expires_at > now()
    for update;
  if not found then return; end if;
  select * into v_delivery from public.external_presentation_deliveries d
    where d.id = v_cap.delivery_id and d.active and d.revoked_at is null and d.expires_at > now()
    for update;
  if not found then return; end if;
  if p_capability_type = 'presenter_invite' then
    if v_cap.redeemed_at is not null then return; end if;
    update public.external_presentation_capabilities set redeemed_at = now() where id = v_cap.id;
    v_role := 'presenter';
  else
    v_role := 'audience';
  end if;
  insert into public.external_presentation_sessions(delivery_id, token_hash, access_role, expires_at)
  values(v_delivery.id, p_session_hash, v_role, least(v_delivery.expires_at, now() + interval '30 days'));
  return query select v_delivery.id, v_role, least(v_delivery.expires_at, now() + interval '30 days');
end;
$$;
revoke all on function public.redeem_external_presentation_capability(text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_external_presentation_capability(text, text, text) to service_role;

-- Frozen artwork lives in a distinct private bucket. No anon/authenticated bucket policies are added.
insert into storage.buckets(id, name, public)
values ('external-presentation-art', 'external-presentation-art', false)
on conflict (id) do nothing;

do $bucket_postcondition$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'external-presentation-art'
      and name = 'external-presentation-art'
      and public is false
  ) then
    raise exception 'Private external-presentation-art bucket was not created or verified';
  end if;
end;
$bucket_postcondition$;
