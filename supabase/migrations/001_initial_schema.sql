-- LiteSpend: AI Voice Budget — Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Mirrors local expo-sqlite tables for real-time cross-device sync.

create extension if not exists "pgcrypto";

create table if not exists public.ledgers (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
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
  user_id uuid not null references auth.users(id) on delete cascade,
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
  user_id uuid not null references auth.users(id) on delete cascade,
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
  user_id uuid not null references auth.users(id) on delete cascade,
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
  user_id uuid not null references auth.users(id) on delete cascade,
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
  user_id uuid not null references auth.users(id) on delete cascade,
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

-- Indexes for fast delta sync
create index if not exists idx_sb_tx_user_updated on public.transactions (user_id, updated_at desc);
create index if not exists idx_sb_acc_user_updated on public.accounts (user_id, updated_at desc);
create index if not exists idx_sb_ledgers_user on public.ledgers (user_id, updated_at desc);

-- Enable Row Level Security (RLS) on every table
alter table public.ledgers enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.recurring_templates enable row level security;

-- Strict user-scoped RLS policies
create policy "Users manage own ledgers" on public.ledgers
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own accounts" on public.accounts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own categories" on public.categories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own transactions" on public.transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own budgets" on public.budgets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own recurring_templates" on public.recurring_templates
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
