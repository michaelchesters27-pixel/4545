-- XAUUSD Trigger-Proof Bot V1 Supabase Schema
-- Run this in Supabase SQL Editor for a NEW project or after clearing old tables.

create extension if not exists pgcrypto;

create table if not exists bot_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists bot_state (
  id text primary key default 'main',
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists trade_setups (
  id uuid primary key default gen_random_uuid(),
  symbol text not null default 'XAU/USD',
  direction text not null check (direction in ('BUY','SELL')),
  status text not null default 'PENDING',
  setup_type text,
  source text,
  test_mode boolean not null default true,
  auto_trading_enabled boolean not null default false,

  entry numeric not null,
  sl numeric not null,
  current_sl numeric,
  original_sl numeric,
  tp numeric not null,
  proof_price numeric,
  protection_price numeric,
  stop_distance numeric,
  proof_rr numeric default 0.30,
  protection_rr numeric default 0.50,
  final_tp_rr numeric default 1.50,

  lot_size numeric default 0.01,
  score integer default 0,
  pending_expiry_at timestamptz,
  triggered_at timestamptz,
  proof_hit_at timestamptz,
  protection_hit_at timestamptz,
  closed_at timestamptz,
  result text,
  close_reason text,

  last_price numeric,
  last_tick_at timestamptz,
  max_rr_seen numeric default 0,
  min_rr_seen numeric default 0,

  order_ticket text,
  broker_snapshot jsonb default '{}'::jsonb,
  strategy_snapshot jsonb default '{}'::jsonb,
  manager_snapshot jsonb default '{}'::jsonb,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists trade_setups_status_idx on trade_setups(status);
create index if not exists trade_setups_created_idx on trade_setups(created_at desc);
create index if not exists trade_setups_active_idx on trade_setups(status) where status in ('PENDING','PLACED','TRIGGERED','PROTECTED','WEAK_REACTION');

create table if not exists trade_events (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid references trade_setups(id) on delete cascade,
  event_type text not null,
  message text,
  payload jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists trade_events_trade_idx on trade_events(trade_id, created_at desc);
create index if not exists trade_events_created_idx on trade_events(created_at desc);

create table if not exists mt5_commands (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid references trade_setups(id) on delete cascade,
  command_type text not null,
  status text not null default 'QUEUED',
  payload jsonb default '{}'::jsonb,
  response jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mt5_commands_status_idx on mt5_commands(status, created_at asc);
create index if not exists mt5_commands_trade_idx on mt5_commands(trade_id, created_at desc);

create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_bot_settings_updated_at on bot_settings;
create trigger trg_bot_settings_updated_at before update on bot_settings for each row execute function set_updated_at();

drop trigger if exists trg_bot_state_updated_at on bot_state;
create trigger trg_bot_state_updated_at before update on bot_state for each row execute function set_updated_at();

drop trigger if exists trg_trade_setups_updated_at on trade_setups;
create trigger trg_trade_setups_updated_at before update on trade_setups for each row execute function set_updated_at();

drop trigger if exists trg_mt5_commands_updated_at on mt5_commands;
create trigger trg_mt5_commands_updated_at before update on mt5_commands for each row execute function set_updated_at();

insert into bot_settings(key, value)
values ('main', jsonb_build_object(
  'symbol','XAU/USD',
  'bot_enabled',true,
  'auto_trading_enabled',false,
  'test_mode',true,
  'one_active_trade_only',true,
  'magic_number',270528,
  'fixed_lot_size',0.01,
  'max_lot_size',0.05,
  'max_trades_per_day',3,
  'cooldown_minutes_after_close',30,
  'pending_expiry_minutes',45,
  'weekend_mode','off',
  'active_windows', jsonb_build_array(
    jsonb_build_object('name','London AM','start','08:00','end','11:00','enabled',true),
    jsonb_build_object('name','NY/London overlap','start','13:30','end','16:00','enabled',true)
  ),
  'h1_ema_period',50,
  'h4_ema_period',200,
  'atr_period',14,
  'min_setup_score',72,
  'min_displacement_atr',0.85,
  'sweep_buffer_atr',0.04,
  'sl_buffer_atr',0.12,
  'lookback_swing_candles',36,
  'use_previous_day_levels',true,
  'use_asia_levels',true,
  'use_recent_swing_levels',true,
  'proof_rr',0.30,
  'proof_timeout_minutes',9,
  'protection_rr',0.50,
  'final_tp_rr',1.50,
  'weak_trade_action','CLOSE_EARLY',
  'early_exit_max_loss_rr',0.35,
  'move_sl_to_breakeven_at_protection',true,
  'breakeven_buffer_points',15,
  'trail_after_rr',0.90,
  'trailing_distance_rr',0.35,
  'monitor_interval_seconds',10,
  'max_spread_points',55,
  'require_active_window_for_new_setups',true,
  'allow_synthetic_data',false,
  'updated_by','schema_seed'
))
on conflict (key) do update set value = excluded.value;

insert into bot_state(id, state)
values ('main', jsonb_build_object('status','READY','message','Schema installed. Waiting for first scan.'))
on conflict (id) do nothing;

-- Service-role functions bypass RLS. For a simple private Netlify backend, RLS can stay disabled.
alter table bot_settings disable row level security;
alter table bot_state disable row level security;
alter table trade_setups disable row level security;
alter table trade_events disable row level security;
alter table mt5_commands disable row level security;
