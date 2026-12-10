import { getNeonSql } from './neon';

let usersQuotaSchemaPromise: Promise<void> | null = null;

/**
 * Lightweight, cached once-per-cold-start idempotent schema guard for `public.users`
 * quota columns (`is_pro`, `voice_trial_used_count`, `voice_daily_used_count`,
 * `voice_daily_date`). Safe on existing tables without dropping any data.
 */
export function ensureUsersQuotaSchema(
  sql: ReturnType<typeof getNeonSql> = getNeonSql()
): Promise<void> {
  if (!usersQuotaSchemaPromise) {
    usersQuotaSchemaPromise = (async () => {
      await sql`
        ALTER TABLE public.users
          ADD COLUMN IF NOT EXISTS is_pro BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS voice_trial_used_count INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS voice_daily_used_count INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS voice_daily_date DATE,
          ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'free',
          ADD COLUMN IF NOT EXISTS voice_monthly_used_count INTEGER NOT NULL DEFAULT 0,
          ADD COLUMN IF NOT EXISTS voice_monthly_period TEXT
      `;
    })().catch((err) => {
      usersQuotaSchemaPromise = null;
      throw err;
    });
  }
  return usersQuotaSchemaPromise;
}
