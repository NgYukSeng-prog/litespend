-- LiteSpend: AI Voice Budget — NeonDB (PostgreSQL) Schema
-- Supports Google OAuth (google_sub UNIQUE) and Email/Password login, plus animated avatar_id.

create table if not exists public.users (
  id text primary key,
  google_sub text unique,
  email text not null unique,
  name text not null,
  avatar_url text,
  avatar_id text not null default 'shiba',
  password_hash text,
  is_pro boolean not null default false,
  voice_trial_used_count integer not null default 0,
  voice_daily_used_count integer not null default 0,
  voice_daily_date text,
  created_at bigint not null,
  last_login_at bigint not null
);

create table if not exists public.ledgers (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  name text not null,
  currency text not null default 'USD',
  icon text not null default 'book-open',
  is_default boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create table if not exists public.accounts (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  ledger_id text not null references public.ledgers(id) on delete cascade,
  name text not null,
  type text not null check (type in ('cash','bank','ewallet','credit_card','savings_investment')),
  currency text not null default 'USD',
  balance_minor bigint not null default 0,
  statement_day integer,
  due_day integer,
  credit_limit_minor bigint,
  is_primary boolean not null default false,
  icon text not null default 'wallet',
  color text not null default '#3B82F6',
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create table if not exists public.categories (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('expense','income')),
  icon text not null default 'tag',
  color text not null default '#64748B',
  sort_order integer not null default 0,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create table if not exists public.transactions (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  ledger_id text not null references public.ledgers(id) on delete cascade,
  type text not null check (type in ('expense','income','transfer','reimbursement')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  account_id text not null references public.accounts(id),
  to_account_id text,
  to_amount_minor bigint,
  exchange_rate double precision not null default 1.0,
  fee_minor bigint not null default 0,
  category_id text,
  note text not null default '',
  tags_json jsonb not null default '[]'::jsonb,
  date_iso text not null,
  status text not null default 'posted' check (status in ('posted','planned')),
  batch_id text,
  recurring_template_id text,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create table if not exists public.budgets (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  ledger_id text not null references public.ledgers(id) on delete cascade,
  category_id text not null,
  period text not null check (period in ('weekly','monthly')),
  limit_minor bigint not null check (limit_minor >= 0),
  carryover_enabled boolean not null default false,
  carryover_cap_minor bigint,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create table if not exists public.recurring_templates (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  ledger_id text not null references public.ledgers(id) on delete cascade,
  type text not null check (type in ('expense','income','transfer','reimbursement')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  account_id text not null,
  to_account_id text,
  category_id text,
  note text not null default '',
  tags_json jsonb not null default '[]'::jsonb,
  frequency text not null check (frequency in ('daily','weekly','monthly','yearly')),
  next_due_date_iso text not null,
  auto_post boolean not null default false,
  is_active boolean not null default true,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint
);

create index if not exists idx_neon_users_google_sub on public.users (google_sub);
create index if not exists idx_neon_tx_user_updated on public.transactions (user_id, updated_at desc);
create index if not exists idx_neon_acc_user_updated on public.accounts (user_id, updated_at desc);
create index if not exists idx_neon_ledgers_user on public.ledgers (user_id, updated_at desc);
create index if not exists idx_neon_budgets_user on public.budgets (user_id, updated_at desc);
create index if not exists idx_neon_recurring_user on public.recurring_templates (user_id, updated_at desc);

-- Idempotent quota column upgrade for existing users tables
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_pro BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS voice_trial_used_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voice_daily_used_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voice_daily_date DATE;
