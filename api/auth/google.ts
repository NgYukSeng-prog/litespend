/**
 * POST /api/auth/google
 *
 * Verifies a Google OAuth token (id_token or access_token), enforces a single account per Google user
 * in NeonDB `public.users`, and issues a signed HMAC-SHA256 session token.
 */

import { ensureUsersQuotaSchema } from '../_lib/db';
import { getCorsHeaders, getNeonSql, signSessionToken } from '../_lib/neon';
import { isUnlimitedOwnerEmail, resolveUserPlanMeta } from '../_lib/voiceQuota';

interface GoogleTokenRequest {
  id_token?: string;
  access_token?: string;
}

interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

async function verifyGoogleCredentials(body: GoogleTokenRequest): Promise<GoogleProfile> {
  if (body.id_token) {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.id_token)}`
    );
    if (!res.ok) {
      throw new Error('Invalid Google ID token.');
    }
    const info = (await res.json()) as {
      sub?: string;
      email?: string;
      email_verified?: string;
      name?: string;
      picture?: string;
      aud?: string;
    };
    const expectedClientId = process.env.GOOGLE_CLIENT_ID;
    if (expectedClientId && info.aud !== expectedClientId) {
      throw new Error('Google token audience mismatch.');
    }
    if (!info.sub || !info.email) {
      throw new Error('Google ID token missing sub or email.');
    }
    return {
      sub: info.sub,
      email: info.email.toLowerCase(),
      name: info.name ?? info.email.split('@')[0],
      picture: info.picture,
    };
  }

  if (body.access_token) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${body.access_token}` },
    });
    if (!res.ok) {
      throw new Error('Invalid Google access token.');
    }
    const info = (await res.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };
    if (!info.sub || !info.email) {
      throw new Error('Google userinfo missing sub or email.');
    }
    return {
      sub: info.sub,
      email: info.email.toLowerCase(),
      name: info.name ?? info.email.split('@')[0],
      picture: info.picture,
    };
  }

  throw new Error('Provide either id_token or access_token.');
}

export async function OPTIONS(req: Request) {
  return new Response('ok', { headers: getCorsHeaders(req) });
}

export async function POST(req: Request) {
  const headers = getCorsHeaders(req);
  try {
    const body = (await req.json()) as GoogleTokenRequest;
    const profile = await verifyGoogleCredentials(body);
    const sql = getNeonSql();
    await ensureUsersQuotaSchema(sql);
    const now = Date.now();

    // Check if user already exists by google_sub OR email (prevents duplicate account conflict)
    const existingRows = (await sql`
      SELECT id, google_sub, email, name, avatar_url, avatar_id, is_pro, voice_trial_used_count, plan_tier, voice_monthly_used_count, voice_monthly_period
      FROM public.users
      WHERE google_sub = ${profile.sub} OR lower(email) = ${profile.email}
      LIMIT 1
    `) as Array<{
      id: string;
      google_sub: string | null;
      email: string;
      name: string;
      avatar_url: string | null;
      avatar_id: string;
      is_pro: boolean;
      voice_trial_used_count: number;
      plan_tier: string | null;
      voice_monthly_used_count: number | null;
      voice_monthly_period: string | null;
    }>;

    let user: (typeof existingRows)[number];
    const ownerPro = isUnlimitedOwnerEmail(profile.email);

    if (existingRows.length > 0) {
      const updated = (await sql`
        UPDATE public.users
        SET
          google_sub = COALESCE(google_sub, ${profile.sub}),
          email = lower(email),
          name = COALESCE(NULLIF(name, ''), ${profile.name}),
          avatar_url = COALESCE(${profile.picture ?? null}, avatar_url),
          is_pro = CASE WHEN ${ownerPro} THEN true ELSE is_pro END,
          plan_tier = CASE WHEN ${ownerPro} THEN 'pro' ELSE COALESCE(plan_tier, 'free') END,
          last_login_at = ${now}
        WHERE id = ${existingRows[0].id}
        RETURNING id, google_sub, email, name, avatar_url, avatar_id, is_pro, voice_trial_used_count, plan_tier, voice_monthly_used_count, voice_monthly_period
      `) as typeof existingRows;
      user = updated[0];
    } else {
      const userId = `usr_${profile.sub}`;
      const inserted = (await sql`
        INSERT INTO public.users (id, google_sub, email, name, avatar_url, avatar_id, is_pro, plan_tier, voice_trial_used_count, voice_daily_used_count, voice_monthly_used_count, created_at, last_login_at)
        VALUES (${userId}, ${profile.sub}, ${profile.email}, ${profile.name}, ${profile.picture ?? null}, 'shiba', ${ownerPro}, ${ownerPro ? 'pro' : 'free'}, 0, 0, 0, ${now}, ${now})
        RETURNING id, google_sub, email, name, avatar_url, avatar_id, is_pro, voice_trial_used_count, plan_tier, voice_monthly_used_count, voice_monthly_period
      `) as typeof existingRows;
      user = inserted[0];
    }

    const planMeta = resolveUserPlanMeta(user, new Date().toISOString().slice(0, 10), user.email);
    const token = signSessionToken({ userId: user.id, email: user.email });
    return new Response(
      JSON.stringify({
        token,
        user: {
          ...user,
          ...planMeta,
        },
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Google auth failed' }),
      { status: 401, headers }
    );
  }
}
