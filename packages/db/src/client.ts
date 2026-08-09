import { Database as BunSqliteDatabase } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as schema from "./schema";

const DEFAULT_DB_DIR = `${process.cwd()}/data`;
const DB_PATH = process.env.DATABASE_URL || `${DEFAULT_DB_DIR}/researchflow.db`;
const MIGRATIONS_DIR =
  process.env.MIGRATIONS_DIR || `${process.cwd()}/drizzle`;

let database: ReturnType<typeof drizzle> | null = null;

export function getDb() {
  if (database) return database;

  if (!process.env.DATABASE_URL) {
    mkdirSync(DEFAULT_DB_DIR, { recursive: true });
  }

  const sqlite = new BunSqliteDatabase(DB_PATH, { create: true });
  sqlite.exec("PRAGMA journal_mode = WAL");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("PRAGMA busy_timeout = 5000");

  const nextDatabase = drizzle(sqlite, { schema });
  migrate(nextDatabase, { migrationsFolder: MIGRATIONS_DIR });
  database = nextDatabase;
  return database;
}

export type Database = ReturnType<typeof getDb>;
