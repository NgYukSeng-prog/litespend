/**
 * POST /api/auth/google
 *
 * Verifies a Google OAuth token (id_token or access_token), enforces a single account per Google user
 * via `users.google_sub` UNIQUE constraint in NeonDB, and issues a signed session token.
 */

import { API_CORS_HEADERS, getNeonSql, signSessionToken } from '../_lib/neon';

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
      email: info.email,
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
      email: info.email,
      name: info.name ?? info.email.split('@')[0],
      picture: info.picture,
    };
  }

  throw new Error('Provide either id_token or access_token.');
}

export async function OPTIONS() {
  return new Response('ok', { headers: API_CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as GoogleTokenRequest;
    const profile = await verifyGoogleCredentials(body);
    const sql = getNeonSql();
    const now = Date.now();
    const userId = `usr_${profile.sub}`;

    const rows = (await sql`
      INSERT INTO public.users (id, google_sub, email, name, avatar_url, avatar_id, created_at, last_login_at)
      VALUES (${userId}, ${profile.sub}, ${profile.email.toLowerCase()}, ${profile.name}, ${profile.picture ?? null}, 'shiba', ${now}, ${now})
      ON CONFLICT (google_sub) DO UPDATE SET
        email = EXCLUDED.email,
        name = EXCLUDED.name,
        avatar_url = EXCLUDED.avatar_url,
        last_login_at = EXCLUDED.last_login_at
      RETURNING id, google_sub, email, name, avatar_url, avatar_id
    `) as Array<{
      id: string;
      google_sub: string;
      email: string;
      name: string;
      avatar_url: string | null;
      avatar_id: string;
    }>;

    const user = rows[0];
    const token = signSessionToken({ userId: user.id, email: user.email });

    return new Response(JSON.stringify({ token, user }), {
      status: 200,
      headers: API_CORS_HEADERS,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Google auth failed' }),
      { status: 401, headers: API_CORS_HEADERS }
    );
  }
}
