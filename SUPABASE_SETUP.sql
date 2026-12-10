-- ROAD CALCULATOR PRO: cloud sync table
-- Run this script in Supabase Dashboard > SQL Editor.
create table if not exists public.road_user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.road_user_data enable row level security;

-- Each signed-in user can read and change only their own backup.
drop policy if exists "Users can read their own road data" on public.road_user_data;
create policy "Users can read their own road data"
  on public.road_user_data for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own road data" on public.road_user_data;
create policy "Users can insert their own road data"
  on public.road_user_data for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own road data" on public.road_user_data;
create policy "Users can update their own road data"
  on public.road_user_data for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- v9.5: public profile row created automatically for every new account.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (user_id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Explicit least-privilege grants for the browser client. RLS remains the row-level boundary.
revoke all on table public.road_user_data from anon;
grant select, insert, update on table public.road_user_data to authenticated;
revoke all on table public.profiles from anon;
grant select, update on table public.profiles to authenticated;
