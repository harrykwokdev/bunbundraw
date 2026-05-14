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

  _db = drizzle(_sqlite, { schema });
  return _db;
}

export type Database = ReturnType<typeof getDb>;
