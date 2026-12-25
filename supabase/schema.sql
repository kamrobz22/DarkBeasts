-- DARK BEASTS persistent data schema
-- Run this file once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null unique,
  username text,
  display_name text,
  balance numeric(20,8) not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.beast_collection (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  beast_code text not null check (beast_code in ('FANG','RAZOR','GORAK','VENOM','SHADOW','TITAN')),
  level integer not null default 1 check (level >= 1),
  experience bigint not null default 0 check (experience >= 0),
  acquired_at timestamptz not null default now(),
  unique (player_id, beast_code)
);

create table if not exists public.deposits (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  network text not null check (network in ('TON','USDT_BEP20')),
  amount numeric(20,8) not null check (amount > 0),
  txid text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (network, txid)
);

create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  network text not null check (network in ('TON','USDT_BEP20')),
  amount numeric(20,8) not null check (amount > 0),
  wallet_address text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  admin_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.balance_ledger (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  amount numeric(20,8) not null check (amount <> 0),
  entry_type text not null check (entry_type in ('deposit','withdrawal','purchase','reward','adjustment')),
  reference_id uuid,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.legacy_progress (
  player_id uuid primary key references public.players(id) on delete cascade,
  legacy_level integer not null default 1 check (legacy_level >= 1),
  achievements jsonb not null default '[]'::jsonb,
  relics jsonb not null default '[]'::jsonb,
  lore_discoveries jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists deposits_player_created_idx on public.deposits(player_id, created_at desc);
create index if not exists withdrawals_player_created_idx on public.withdrawals(player_id, created_at desc);
create index if not exists ledger_player_created_idx on public.balance_ledger(player_id, created_at desc);

-- All access is server-side only. Never expose the service-role/secret key in the browser.
alter table public.players enable row level security;
alter table public.beast_collection enable row level security;
alter table public.deposits enable row level security;
alter table public.withdrawals enable row level security;
alter table public.balance_ledger enable row level security;
alter table public.legacy_progress enable row level security;

-- No anon/authenticated policies are intentionally created.


-- Persistent referral tracking: one record per invited Telegram account.
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_telegram_id bigint not null,
  invitee_telegram_id bigint not null unique,
  reward_amount numeric(20,8) not null default 0.03 check (reward_amount = 0.03),
  status text not null default 'pending' check (status in ('pending','credited')),
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  check (referrer_telegram_id <> invitee_telegram_id)
);

create index if not exists referrals_referrer_created_idx
  on public.referrals(referrer_telegram_id, created_at desc);

alter table public.referrals enable row level security;

create or replace function public.process_referral(p_invitee_telegram_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  referral_row public.referrals%rowtype;
  referrer_row public.players%rowtype;
begin
  select * into referral_row
  from public.referrals
  where invitee_telegram_id = p_invitee_telegram_id
  for update;

  if not found then
    return jsonb_build_object('status', 'none');
  end if;

  if referral_row.status = 'credited' then
    return jsonb_build_object('status', 'already_credited');
  end if;

  select * into referrer_row
  from public.players
  where telegram_id = referral_row.referrer_telegram_id
  for update;

  if not found then
    return jsonb_build_object('status', 'pending_referrer');
  end if;

  update public.players
  set balance = balance + referral_row.reward_amount,
      updated_at = now()
  where id = referrer_row.id;

  insert into public.balance_ledger(player_id, amount, entry_type, reference_id, note)
  values (
    referrer_row.id,
    referral_row.reward_amount,
    'reward',
    referral_row.id,
    'DARK BEASTS referral reward'
  );

  update public.referrals
  set status = 'credited', credited_at = now()
  where id = referral_row.id;

  return jsonb_build_object('status', 'credited', 'reward', referral_row.reward_amount);
end;
$$;

revoke all on function public.process_referral(bigint) from public, anon, authenticated;
grant execute on function public.process_referral(bigint) to service_role;
grant all privileges on public.referrals to service_role;


-- Daily in-game rewards (separate from the USD wallet).
create table if not exists public.daily_checkins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  checkin_date date not null,
  streak_day integer not null check (streak_day between 1 and 7),
  reward_points integer not null check (reward_points > 0),
  created_at timestamptz not null default now(),
  unique (player_id, checkin_date)
);

create index if not exists daily_checkins_player_date_idx
  on public.daily_checkins(player_id, checkin_date desc);

alter table public.daily_checkins enable row level security;

-- Server-only claim operation. One claim per Algiers calendar day.
create or replace function public.claim_daily_checkin(
  p_telegram_id bigint,
  p_timezone text default 'Africa/Algiers'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_player_id uuid;
  v_today date;
  v_previous_day integer;
  v_streak integer;
  v_reward integer;
  v_existing public.daily_checkins%rowtype;
begin
  if p_timezone is distinct from 'Africa/Algiers' then
    raise exception 'Unsupported timezone';
  end if;

  select id into v_player_id
  from public.players
  where telegram_id = p_telegram_id
  for update;

  if not found then
    raise exception 'Player not found';
  end if;

  v_today := pg_catalog.timezone('Africa/Algiers', pg_catalog.now())::date;

  select * into v_existing
  from public.daily_checkins
  where player_id = v_player_id and checkin_date = v_today;

  if found then
    return pg_catalog.jsonb_build_object(
      'claimed', false,
      'streak_day', v_existing.streak_day,
      'reward_points', v_existing.reward_points
    );
  end if;

  select streak_day into v_previous_day
  from public.daily_checkins
  where player_id = v_player_id
    and checkin_date = v_today - 1;

  if found then
    v_streak := case when v_previous_day >= 7 then 1 else v_previous_day + 1 end;
  else
    v_streak := 1;
  end if;

  v_reward := case v_streak
    when 1 then 10
    when 2 then 15
    when 3 then 20
    when 4 then 25
    when 5 then 30
    when 6 then 35
    when 7 then 90
  end;

  insert into public.daily_checkins(player_id, checkin_date, streak_day, reward_points)
  values (v_player_id, v_today, v_streak, v_reward)
  on conflict (player_id, checkin_date) do nothing;

  if not found then
    return pg_catalog.jsonb_build_object(
      'claimed', false,
      'streak_day', v_streak,
      'reward_points', v_reward
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'claimed', true,
    'streak_day', v_streak,
    'reward_points', v_reward
  );
end;
$function$;

revoke all on function public.claim_daily_checkin(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_daily_checkin(bigint, text) to service_role;
