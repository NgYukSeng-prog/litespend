/**
 * POST /api/auth/profile
 * Updates the signed-in user's display name and animated avatar_id in NeonDB.
 */

import {
  API_CORS_HEADERS,
  extractBearerToken,
  getNeonSql,
  verifySessionToken,
} from '../_lib/neon';

export async function OPTIONS() {
  return new Response('ok', { headers: API_CORS_HEADERS });
}

export async function POST(req: Request) {
  const token = extractBearerToken(req);
  const claims = token ? verifySessionToken(token) : null;
  if (!claims) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: API_CORS_HEADERS,
    });
  }

  try {
    const body = (await req.json()) as { name?: string; avatar_id?: string };
    const sql = getNeonSql();
    const rows = (await sql`
      UPDATE public.users
      SET
        name = COALESCE(${body.name?.trim() || null}, name),
        avatar_id = COALESCE(${body.avatar_id || null}, avatar_id)
      WHERE id = ${claims.userId}
      RETURNING id, google_sub, email, name, avatar_url, avatar_id
    `) as Array<Record<string, unknown>>;

    return new Response(JSON.stringify({ user: rows[0] }), {
      status: 200,
      headers: API_CORS_HEADERS,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Profile update failed' }),
      { status: 500, headers: API_CORS_HEADERS }
    );
  }
}
