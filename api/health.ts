import { API_CORS_HEADERS, getNeonSql } from './_lib/neon';

export async function OPTIONS() {
  return new Response('ok', { headers: API_CORS_HEADERS });
}

export async function GET() {
  try {
    const sql = getNeonSql();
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
      { status: 200, headers: API_CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'DB error' }),
      { status: 500, headers: API_CORS_HEADERS }
    );
  }
}
