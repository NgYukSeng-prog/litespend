import { ensureUsersQuotaSchema } from './_lib/db';
import { getCorsHeaders, getNeonSql } from './_lib/neon';

export async function OPTIONS(req: Request) {
  return new Response('ok', { headers: getCorsHeaders(req) });
}

export async function GET(req: Request) {
  const headers = getCorsHeaders(req);
  try {
    const sql = getNeonSql();
    await ensureUsersQuotaSchema(sql);
    const tables = (await sql`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
    `) as Array<{ tablename: string }>;
    return new Response(
      JSON.stringify({
        ok: true,
        database: 'neondb',
        tableCount: tables.length,
        tables: tables.map((r) => r.tablename),
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'DB error' }),
      { status: 500, headers }
    );
  }
}
