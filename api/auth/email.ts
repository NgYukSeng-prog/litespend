/**
 * POST /api/auth/email
 *
 * Register or sign in with Email + Password (persisted in NeonDB `public.users`),
 * storing the user's chosen `avatar_id`.
 */

import crypto from 'node:crypto';
import { API_CORS_HEADERS, getNeonSql, signSessionToken } from '../_lib/neon';

interface EmailAuthRequest {
  mode: 'login' | 'register';
  email: string;
  password: string;
  name?: string;
  avatar_id?: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export async function OPTIONS() {
  return new Response('ok', { headers: API_CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as EmailAuthRequest;
    const email = body.email?.trim().toLowerCase();
    const password = body.password ?? '';

    if (!email || !email.includes('@')) {
      return new Response(JSON.stringify({ error: 'Please enter a valid email address.' }), {
        status: 400,
        headers: API_CORS_HEADERS,
      });
    }
    if (password.length < 6) {
      return new Response(
        JSON.stringify({ error: 'Password must be at least 6 characters.' }),
        { status: 400, headers: API_CORS_HEADERS }
      );
    }

    const sql = getNeonSql();
    const now = Date.now();

    if (body.mode === 'register') {
      const existing = (await sql`
        SELECT id FROM public.users WHERE lower(email) = ${email} LIMIT 1
      `) as Array<{ id: string }>;

      if (existing.length > 0) {
        return new Response(
          JSON.stringify({ error: 'An account with this email already exists. Please sign in.' }),
          { status: 409, headers: API_CORS_HEADERS }
        );
      }

      const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
      const name = body.name?.trim() || email.split('@')[0];
      const avatarId = body.avatar_id || 'shiba';
      const pwHash = hashPassword(password);

      const rows = (await sql`
        INSERT INTO public.users (id, google_sub, email, name, avatar_url, avatar_id, password_hash, created_at, last_login_at)
        VALUES (${id}, NULL, ${email}, ${name}, NULL, ${avatarId}, ${pwHash}, ${now}, ${now})
        RETURNING id, google_sub, email, name, avatar_url, avatar_id
      `) as Array<Record<string, unknown>>;

      const user = rows[0];
      const token = signSessionToken({ userId: String(user.id), email });
      return new Response(JSON.stringify({ token, user }), {
        status: 200,
        headers: API_CORS_HEADERS,
      });
    }

    // Login mode
    const rows = (await sql`
      SELECT id, google_sub, email, name, avatar_url, avatar_id, password_hash
      FROM public.users
      WHERE lower(email) = ${email}
      LIMIT 1
    `) as Array<{
      id: string;
      google_sub: string | null;
      email: string;
      name: string;
      avatar_url: string | null;
      avatar_id: string;
      password_hash: string | null;
    }>;

    const found = rows[0];
    if (!found || !found.password_hash || !verifyPassword(password, found.password_hash)) {
      return new Response(JSON.stringify({ error: 'Invalid email or password.' }), {
        status: 401,
        headers: API_CORS_HEADERS,
      });
    }

    await sql`UPDATE public.users SET last_login_at = ${now} WHERE id = ${found.id}`;
    const token = signSessionToken({ userId: found.id, email: found.email });

    return new Response(
      JSON.stringify({
        token,
        user: {
          id: found.id,
          google_sub: found.google_sub,
          email: found.email,
          name: found.name,
          avatar_url: found.avatar_url,
          avatar_id: found.avatar_id ?? 'shiba',
        },
      }),
      { status: 200, headers: API_CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Authentication failed' }),
      { status: 500, headers: API_CORS_HEADERS }
    );
  }
}
