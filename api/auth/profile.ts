/**
 * POST /api/auth/profile
 * Updates the signed-in user's display name and animated avatar_id in NeonDB.
 */

import { ensureUsersQuotaSchema } from '../_lib/db';
import {
  extractBearerToken,
  getCorsHeaders,
  getNeonSql,
  verifySessionToken,
} from '../_lib/neon';
import { isUnlimitedOwnerEmail, resolveUserPlanMeta } from '../_lib/voiceQuota';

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
    const sql = getNeonSql();
    await ensureUsersQuotaSchema(sql);
    const ownerPro = isUnlimitedOwnerEmail(claims.email);
    const rows = (await sql`
      UPDATE public.users
      SET
        is_pro = CASE WHEN ${ownerPro} THEN true ELSE is_pro END,
        plan_tier = CASE WHEN ${ownerPro} THEN 'pro' ELSE COALESCE(plan_tier, 'free') END
      WHERE id = ${claims.userId}
      RETURNING id, google_sub, email, name, avatar_url, avatar_id, is_pro, voice_trial_used_count, plan_tier, voice_monthly_used_count, voice_monthly_period
    `) as Array<Record<string, unknown>>;

    if (!rows[0]) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers,
      });
    }

    const planMeta = resolveUserPlanMeta(rows[0], new Date().toISOString().slice(0, 10), claims.email);
    return new Response(JSON.stringify({ user: { ...rows[0], ...planMeta } }), {
      status: 200,
      headers,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Profile fetch failed' }),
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
    const body = (await req.json()) as { name?: string; avatar_id?: string };
    const sql = getNeonSql();
    await ensureUsersQuotaSchema(sql);
    const ownerPro = isUnlimitedOwnerEmail(claims.email);
    const rows = (await sql`
      UPDATE public.users
      SET
        name = COALESCE(${body.name?.trim() || null}, name),
        avatar_id = COALESCE(${body.avatar_id || null}, avatar_id),
        is_pro = CASE WHEN ${ownerPro} THEN true ELSE is_pro END,
        plan_tier = CASE WHEN ${ownerPro} THEN 'pro' ELSE COALESCE(plan_tier, 'free') END
      WHERE id = ${claims.userId}
      RETURNING id, google_sub, email, name, avatar_url, avatar_id, is_pro, voice_trial_used_count, plan_tier, voice_monthly_used_count, voice_monthly_period
    `) as Array<Record<string, unknown>>;

    const planMeta = rows[0]
      ? resolveUserPlanMeta(rows[0], new Date().toISOString().slice(0, 10), claims.email)
      : null;

    return new Response(
      JSON.stringify({ user: rows[0] && planMeta ? { ...rows[0], ...planMeta } : rows[0] }),
      {
        status: 200,
        headers,
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Profile update failed' }),
      { status: 500, headers }
    );
  }
}
