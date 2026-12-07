import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { applyMigrations } from "../src/lib/db/migrations";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(dirname(here));
const migrationsDir = join(repoRoot, "database", "migrations");

function databaseName(connectionString: string, label: string): string {
  const url = new URL(connectionString);
  if (url.protocol !== "mysql:") throw new Error(`${label} harus memakai protokol mysql://`);
  return decodeURIComponent(url.pathname.replace(/^\//, ""));
}

function assertSafeTestDatabase(connectionString: string): string {
  const name = databaseName(connectionString, "TEST_DATABASE_URL");
  if (!name || !/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`Nama database test tidak valid: ${JSON.stringify(name)}`);
  }
  if (!/test/i.test(name)) {
    throw new Error(
      `Menolak mereset database "${name}". TEST_DATABASE_URL harus menunjuk database khusus test (nama mengandung "test").`,
    );
  }
  const production = process.env.DATABASE_URL;
  if (production) {
    let productionName: string | null = null;
    try {
      productionName = databaseName(production, "DATABASE_URL");
    } catch {
      productionName = null;
    }
    if (productionName === name) {
      throw new Error(
        `Menolak mereset "${name}" karena sama dengan DATABASE_URL utama. Gunakan database test terpisah.`,
      );
    }
  }
  return name;
}

/**
 * Drops and recreates the disposable integration-test database, then applies
 * every migration. It refuses non-test database names and the configured main
 * database, so a misconfigured TEST_DATABASE_URL cannot wipe real data.
 */
export async function resetTestDatabase(connectionString: string): Promise<void> {
  const name = assertSafeTestDatabase(connectionString);
  const url = new URL(connectionString);
  const admin = await mysql.createConnection({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  });
  try {
    await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  } finally {
    await admin.end();
  }

  const pool = mysql.createPool(connectionString);
  try {
    await applyMigrations(pool, migrationsDir);
  } finally {
    await pool.end();
  }
}
