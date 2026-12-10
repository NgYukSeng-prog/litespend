/**
 * GET /api/sync?since=<ms>  — Pull all updated records for the authenticated user from NeonDB.
 * POST /api/sync            — Push local changes strictly scoped to authenticated `user_id` & owned foreign keys.
 */

import {
  extractBearerToken,
  getCorsHeaders,
  getNeonSql,
  verifySessionToken,
} from './_lib/neon';

interface SyncPushPayload {
  ledgers?: Array<Record<string, unknown>>;
  accounts?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  budgets?: Array<Record<string, unknown>>;
  recurringTemplates?: Array<Record<string, unknown>>;
}

export async function OPTIONS(req: Request) {
  return new Response('ok', { headers: getCorsHeaders(req) });
}

export async function GET(req: Request) {
  const headers = getCorsHeaders(req);
  const token = extractBearerToken(req);
  const claims = token ? verifySessionToken(token) : null;
  if (!claims) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers,
    });
  }

  try {
    const url = new URL(req.url);
    const since = Number(url.searchParams.get('since') ?? 0) || 0;
    const sql = getNeonSql();

    const [ledgers, accounts, transactions, budgets, recurringTemplates] = await Promise.all([
      sql`SELECT * FROM public.ledgers WHERE user_id = ${claims.userId} AND updated_at > ${since}`,
      sql`SELECT * FROM public.accounts WHERE user_id = ${claims.userId} AND updated_at > ${since}`,
      sql`SELECT * FROM public.transactions WHERE user_id = ${claims.userId} AND updated_at > ${since}`,
      sql`SELECT * FROM public.budgets WHERE user_id = ${claims.userId} AND updated_at > ${since}`,
      sql`SELECT * FROM public.recurring_templates WHERE user_id = ${claims.userId} AND updated_at > ${since}`,
    ]);

    return new Response(
      JSON.stringify({
        serverTime: Date.now(),
        ledgers,
        accounts,
        transactions,
        budgets,
        recurringTemplates,
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'NeonDB pull failed' }),
      { status: 500, headers }
    );
  }
}

export async function POST(req: Request) {
  const headers = getCorsHeaders(req);
  const token = extractBearerToken(req);
  const claims = token ? verifySessionToken(token) : null;
  if (!claims) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers,
    });
  }

  try {
    const body = (await req.json()) as SyncPushPayload;
    const sql = getNeonSql();
    const uid = claims.userId;
    let pushedCount = 0;

    // Track owned ledger & account IDs to prevent cross-user foreign key references
    const ownedLedgerRows = (await sql`
      SELECT id FROM public.ledgers WHERE user_id = ${uid}
    `) as Array<{ id: string }>;
    const ownedLedgers = new Set(ownedLedgerRows.map((r) => r.id));

    for (const l of body.ledgers ?? []) {
      const ledgerId = String(l.id);
      const inserted = (await sql`
        INSERT INTO public.ledgers (id, user_id, name, currency, icon, is_default, created_at, updated_at, deleted_at)
        VALUES (${ledgerId}, ${uid}, ${String(l.name)}, ${String(l.currency ?? 'USD')}, ${String(l.icon ?? 'book-open')}, ${Boolean(l.isDefault)}, ${Number(l.createdAt)}, ${Number(l.updatedAt)}, ${l.deletedAt != null ? Number(l.deletedAt) : null})
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          currency = EXCLUDED.currency,
          icon = EXCLUDED.icon,
          is_default = EXCLUDED.is_default,
          updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at
        WHERE public.ledgers.user_id = ${uid} AND EXCLUDED.updated_at >= public.ledgers.updated_at
        RETURNING id
      `) as Array<{ id: string }>;
      if (inserted.length > 0) {
        ownedLedgers.add(ledgerId);
        pushedCount++;
      }
    }

    const ownedAccountRows = (await sql`
      SELECT id FROM public.accounts WHERE user_id = ${uid}
    `) as Array<{ id: string }>;
    const ownedAccounts = new Set(ownedAccountRows.map((r) => r.id));

    for (const a of body.accounts ?? []) {
      const ledgerId = String(a.ledgerId);
      if (!ownedLedgers.has(ledgerId)) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: referenced ledger does not belong to caller.' }),
          { status: 403, headers }
        );
      }
      const accountId = String(a.id);
      const inserted = (await sql`
        INSERT INTO public.accounts (id, user_id, ledger_id, name, type, currency, balance_minor, statement_day, due_day, credit_limit_minor, is_primary, icon, color, created_at, updated_at, deleted_at)
        VALUES (${accountId}, ${uid}, ${ledgerId}, ${String(a.name)}, ${String(a.type)}, ${String(a.currency ?? 'USD')}, ${Number(a.balanceMinor ?? 0)}, ${a.statementDay != null ? Number(a.statementDay) : null}, ${a.dueDay != null ? Number(a.dueDay) : null}, ${a.creditLimitMinor != null ? Number(a.creditLimitMinor) : null}, ${Boolean(a.isPrimary)}, ${String(a.icon ?? 'wallet')}, ${String(a.color ?? '#3B82F6')}, ${Number(a.createdAt)}, ${Number(a.updatedAt)}, ${a.deletedAt != null ? Number(a.deletedAt) : null})
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          type = EXCLUDED.type,
          currency = EXCLUDED.currency,
          balance_minor = EXCLUDED.balance_minor,
          statement_day = EXCLUDED.statement_day,
          due_day = EXCLUDED.due_day,
          credit_limit_minor = EXCLUDED.credit_limit_minor,
          is_primary = EXCLUDED.is_primary,
          updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at
        WHERE public.accounts.user_id = ${uid} AND EXCLUDED.updated_at >= public.accounts.updated_at
        RETURNING id
      `) as Array<{ id: string }>;
      if (inserted.length > 0) {
        ownedAccounts.add(accountId);
        pushedCount++;
      }
    }

    for (const t of body.transactions ?? []) {
      const ledgerId = String(t.ledgerId);
      const accountId = String(t.accountId);
      if (!ownedLedgers.has(ledgerId) || !ownedAccounts.has(accountId)) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: transaction references unowned ledger or account.' }),
          { status: 403, headers }
        );
      }
      if (t.toAccountId != null && !ownedAccounts.has(String(t.toAccountId))) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: transfer destination account does not belong to caller.' }),
          { status: 403, headers }
        );
      }
      await sql`
        INSERT INTO public.transactions (id, user_id, ledger_id, type, amount_minor, currency, account_id, to_account_id, to_amount_minor, exchange_rate, fee_minor, category_id, note, tags_json, date_iso, status, batch_id, recurring_template_id, created_at, updated_at, deleted_at)
        VALUES (${String(t.id)}, ${uid}, ${ledgerId}, ${String(t.type)}, ${Number(t.amountMinor)}, ${String(t.currency)}, ${accountId}, ${t.toAccountId != null ? String(t.toAccountId) : null}, ${t.toAmountMinor != null ? Number(t.toAmountMinor) : null}, ${Number(t.exchangeRate ?? 1)}, ${Number(t.feeMinor ?? 0)}, ${t.categoryId != null ? String(t.categoryId) : null}, ${String(t.note ?? '')}, ${JSON.stringify(Array.isArray(t.tags) ? t.tags : [])}::jsonb, ${String(t.dateIso)}, ${String(t.status ?? 'posted')}, ${t.batchId != null ? String(t.batchId) : null}, ${t.recurringTemplateId != null ? String(t.recurringTemplateId) : null}, ${Number(t.createdAt)}, ${Number(t.updatedAt)}, ${t.deletedAt != null ? Number(t.deletedAt) : null})
        ON CONFLICT (id) DO UPDATE SET
          type = EXCLUDED.type,
          amount_minor = EXCLUDED.amount_minor,
          currency = EXCLUDED.currency,
          account_id = EXCLUDED.account_id,
          to_account_id = EXCLUDED.to_account_id,
          to_amount_minor = EXCLUDED.to_amount_minor,
          exchange_rate = EXCLUDED.exchange_rate,
          fee_minor = EXCLUDED.fee_minor,
          category_id = EXCLUDED.category_id,
          note = EXCLUDED.note,
          tags_json = EXCLUDED.tags_json,
          date_iso = EXCLUDED.date_iso,
          status = EXCLUDED.status,
          updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at
        WHERE public.transactions.user_id = ${uid} AND EXCLUDED.updated_at >= public.transactions.updated_at
      `;
      pushedCount++;
    }

    for (const b of body.budgets ?? []) {
      const ledgerId = String(b.ledgerId);
      if (!ownedLedgers.has(ledgerId)) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: budget references unowned ledger.' }),
          { status: 403, headers }
        );
      }
      await sql`
        INSERT INTO public.budgets (id, user_id, ledger_id, category_id, period, limit_minor, carryover_enabled, carryover_cap_minor, created_at, updated_at, deleted_at)
        VALUES (${String(b.id)}, ${uid}, ${ledgerId}, ${String(b.categoryId)}, ${String(b.period)}, ${Number(b.limitMinor)}, ${Boolean(b.carryoverEnabled)}, ${b.carryoverCapMinor != null ? Number(b.carryoverCapMinor) : null}, ${Number(b.createdAt)}, ${Number(b.updatedAt)}, ${b.deletedAt != null ? Number(b.deletedAt) : null})
        ON CONFLICT (id) DO UPDATE SET
          limit_minor = EXCLUDED.limit_minor,
          carryover_enabled = EXCLUDED.carryover_enabled,
          carryover_cap_minor = EXCLUDED.carryover_cap_minor,
          updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at
        WHERE public.budgets.user_id = ${uid} AND EXCLUDED.updated_at >= public.budgets.updated_at
      `;
      pushedCount++;
    }

    for (const r of body.recurringTemplates ?? []) {
      const ledgerId = String(r.ledgerId);
      const accountId = String(r.accountId);
      if (!ownedLedgers.has(ledgerId) || !ownedAccounts.has(accountId)) {
        return new Response(
          JSON.stringify({ error: 'Forbidden: recurring template references unowned ledger or account.' }),
          { status: 403, headers }
        );
      }
      await sql`
        INSERT INTO public.recurring_templates (id, user_id, ledger_id, type, amount_minor, currency, account_id, to_account_id, category_id, note, tags_json, frequency, next_due_date_iso, auto_post, is_active, created_at, updated_at, deleted_at)
        VALUES (${String(r.id)}, ${uid}, ${ledgerId}, ${String(r.type)}, ${Number(r.amountMinor)}, ${String(r.currency)}, ${accountId}, ${r.toAccountId != null ? String(r.toAccountId) : null}, ${r.categoryId != null ? String(r.categoryId) : null}, ${String(r.note ?? '')}, ${JSON.stringify(Array.isArray(r.tags) ? r.tags : [])}::jsonb, ${String(r.frequency)}, ${String(r.nextDueDateIso)}, ${Boolean(r.autoPost)}, ${Boolean(r.isActive)}, ${Number(r.createdAt)}, ${Number(r.updatedAt)}, ${r.deletedAt != null ? Number(r.deletedAt) : null})
        ON CONFLICT (id) DO UPDATE SET
          amount_minor = EXCLUDED.amount_minor,
          next_due_date_iso = EXCLUDED.next_due_date_iso,
          is_active = EXCLUDED.is_active,
          updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at
        WHERE public.recurring_templates.user_id = ${uid} AND EXCLUDED.updated_at >= public.recurring_templates.updated_at
      `;
      pushedCount++;
    }

    return new Response(
      JSON.stringify({ ok: true, pushedCount, serverTime: Date.now() }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'NeonDB push failed' }),
      { status: 500, headers }
    );
  }
}
