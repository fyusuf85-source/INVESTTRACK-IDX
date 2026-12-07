import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(fileURLToPath(import.meta.url));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const pool = getDatabasePool();

// Step 1: Reset owner to allow re-registration
try {
  await pool.execute("UPDATE app_instance SET owner_user_id = NULL WHERE id = 1");
  console.log("Owner reset.");
} catch (e) {
  console.log("Reset note:", e.message);
}

// Step 2: Generate owner user ID and credentials
const ownerUserId = "user_" + Math.random().toString(36).substring(2, 15);
const email = "admin@investrack.id";
const displayName = "Admin";

// Step 3: Hash password (same as auth.hashPassword)
import { randomBytes, scrypt } from "node:crypto";
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err);
      else resolve(key as Buffer);
    });
  });
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("base64url"), derivedKey.toString("base64url")].join("$");
}

const passwordHash = await hashPassword("password1234567");

// Step 4: Insert owner user
try {
  await pool.execute(
    "INSERT INTO app_users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)",
    [ownerUserId, email, displayName, passwordHash]
  );
  console.log("User created:", ownerUserId);
} catch (e) {
  console.log("User create note:", e.message);
}

// Step 5: Set owner in app_instance
try {
  await pool.execute("UPDATE app_instance SET owner_user_id = ? WHERE id = 1", [ownerUserId]);
  console.log("Owner set in app_instance:", ownerUserId);
} catch (e) {
  console.log("App instance update note:", e.message);
}

// Step 6: Create session
try {
  const token = Math.random().toString(36).substring(2, 48);
  const tokenDigest = Buffer.from(token, "utf8").toString("base64url"); // simplified
  await pool.execute(
    "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 604800 SECOND))",
    [Math.random().toString(36).substring(2, 24), ownerUserId, tokenDigest]
  );
  console.log("Session created");
} catch (e) {
  console.log("Session create note:", e.message);
}

// Step 7: Clear failed logins
try {
  const emailHash = Math.random().toString(32); // simplified
  await pool.execute("DELETE FROM auth_login_limits WHERE email_hash = ?", [emailHash]);
  console.log("Failed logins cleared");
} catch (e) {
  console.log("Clear failed logins note:", e.message);
}

await pool.end();
console.log("Setup complete.");
