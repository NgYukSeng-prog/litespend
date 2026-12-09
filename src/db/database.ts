import * as SQLite from 'expo-sqlite';
import { INITIAL_SCHEMA_SQL, SCHEMA_VERSION } from './schema';
import { ALL_DEFAULT_CATEGORIES } from './seed';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync('litespend.db');
    await db.execAsync(INITIAL_SCHEMA_SQL);

    const versionRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM schema_meta WHERE key = 'schema_version'`
    );
    if (!versionRow) {
      await db.runAsync(
        `INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('schema_version', ?)`,
        [String(SCHEMA_VERSION)]
      );
    }

    await seedDefaultCategoriesIfEmpty(db);
    await seedDefaultLedgerIfEmpty(db);

    dbInstance = db;
    return db;
  })();

  return initPromise;
}

async function seedDefaultCategoriesIfEmpty(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM categories`);
  if ((row?.cnt ?? 0) > 0) return;

  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const cat of ALL_DEFAULT_CATEGORIES) {
      await db.runAsync(
        `INSERT OR IGNORE INTO categories (id, name, kind, icon, color, sort_order, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [cat.id, cat.name, cat.kind, cat.icon, cat.color, cat.sortOrder, now, now]
      );
    }
  });
}

async function seedDefaultLedgerIfEmpty(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM ledgers WHERE deleted_at IS NULL`
  );
  if ((row?.cnt ?? 0) > 0) return;

  const now = Date.now();
  await db.runAsync(
    `INSERT OR IGNORE INTO ledgers (id, name, currency, icon, is_default, created_at, updated_at, deleted_at)
     VALUES ('ledger_personal', 'Personal', 'USD', 'book-open', 1, ?, ?, NULL)`,
    [now, now]
  );
}
