import { Database as BunSqliteDatabase } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from './schema';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';

const DB_DIR = join(process.cwd(), 'data');
const DB_PATH = process.env.DATABASE_URL || join(DB_DIR, 'researchflow.db');

let _db: ReturnType<typeof drizzle> | null = null;
let _sqlite: BunSqliteDatabase | null = null;

export function getDb() {
  if (_db) return _db;

  if (!existsSync(DB_DIR)) mkdirSync(DB_DIR, { recursive: true });

  _sqlite = new BunSqliteDatabase(DB_PATH, { create: true });
  _sqlite.exec('PRAGMA journal_mode = WAL');
  _sqlite.exec('PRAGMA foreign_keys = ON');

  // Best-effort schema for tables introduced after the initial `drizzle-kit
  // push`. This keeps dev convenient on existing databases; production should
  // still use proper migrations.
  _sqlite.exec(`
    CREATE TABLE IF NOT EXISTS library_items (
      id TEXT PRIMARY KEY,
      workflow_id TEXT,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags TEXT DEFAULT '[]',
      metadata TEXT,
      created_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS library_items_source_idx ON library_items(source);
    CREATE INDEX IF NOT EXISTS library_items_created_at_idx ON library_items(created_at DESC);
  `);

  _db = drizzle(_sqlite, { schema });
  return _db;
}

export type Database = ReturnType<typeof getDb>;
