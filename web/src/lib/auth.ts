import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

function scryptAsync(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number; maxmem: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}
const SESSION_COOKIE = "investtrack_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SCRYPT_N = 32_768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;
const DUMMY_SALT = Buffer.from("investtrack-dummy-salt-v1", "utf8");

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
}

interface SessionUserRow extends RowDataPacket {
  id: string;
  email: string;
  display_name: string;
}

interface OwnerRow extends RowDataPacket {
  owner_user_id: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export function isSameOriginRequest(request: NextRequest): boolean {
  const requestOrigin = request.headers.get("origin");
  const configuredOrigin = process.env.APP_ORIGIN;
  if (process.env.NODE_ENV === "production" && !configuredOrigin) return false;
  const expectedOrigin = configuredOrigin ?? request.nextUrl.origin;
  return requestOrigin === expectedOrigin;
}

export function isValidSetupToken(candidate: string): boolean {
  const configured = process.env.SETUP_TOKEN;
  if (!configured || !/^[\x21-\x7e]{32,}$/.test(configured) || !/^[\x21-\x7e]+$/.test(candidate) || candidate.length !== configured.length) return false;
  return timingSafeEqual(Buffer.from(candidate, "utf8"), Buffer.from(configured, "utf8"));
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAX_MEMORY,
  })) as Buffer;
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("base64url"), derivedKey.toString("base64url")].join("$");
}

async function verifyEncodedPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltText, keyText] = parts;
  if (n !== String(SCRYPT_N) || r !== String(SCRYPT_R) || p !== String(SCRYPT_P)) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltText, "base64url");
    expected = Buffer.from(keyText, "base64url");
  } catch {
    return false;
  }
  if (salt.length !== 16 || expected.length !== SCRYPT_KEY_LENGTH) return false;

  const actual = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAX_MEMORY,
  })) as Buffer;
  return timingSafeEqual(actual, expected);
}

async function burnPasswordCheck(password: string): Promise<void> {
  await scryptAsync(password, DUMMY_SALT, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAX_MEMORY,
  });
}

export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  if (!encoded) {
    await burnPasswordCheck(password);
    return false;
  }
  return verifyEncodedPassword(password, encoded);
}

function emailDigest(email: string): Buffer {
  return createHash("sha256").update(email, "utf8").digest();
}

export type ChangePasswordOutcome = "updated" | "invalid-current-password" | "unauthenticated";

export type ChangePasswordResult = {
  outcome: ChangePasswordOutcome;
  sessionsRevoked: number;
};

/**
 * Changes the password of the signed-in owner and revokes every other session.
 * The password update, session revocation, login-limit reset, and audit event
 * commit atomically. The current session is intentionally kept alive so the
 * owner does not lose their place after changing the password.
 */
export async function changePassword(
  request: NextRequest,
  currentPassword: string,
  newPassword: string,
  pool: Pool = getDatabasePool(),
): Promise<ChangePasswordResult> {
  const sessionUser = await getSessionUser(request, pool);
  if (!sessionUser) return { outcome: "unauthenticated", sessionsRevoked: 0 };

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 128) return { outcome: "unauthenticated", sessionsRevoked: 0 };

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<UserRow[]>(
      "SELECT id, email, display_name, password_hash FROM app_users WHERE id = ? AND is_active = TRUE FOR UPDATE",
      [sessionUser.id],
    );
    const user = rows[0];
    if (!user) {
      await connection.rollback();
      return { outcome: "unauthenticated", sessionsRevoked: 0 };
    }
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      await connection.rollback();
      return { outcome: "invalid-current-password", sessionsRevoked: 0 };
    }

    const passwordHash = await hashPassword(newPassword);
    await connection.execute("UPDATE app_users SET password_hash = ? WHERE id = ?", [passwordHash, user.id]);
    const [revoked] = await connection.execute<ResultSetHeader>(
      "UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND revoked_at IS NULL AND token_hash <> ?",
      [user.id, sessionDigest(token)],
    );
    await connection.execute("DELETE FROM auth_login_limits WHERE email_hash = ?", [emailDigest(user.email)]);
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
       VALUES (?, ?, 'app_user', ?, 'password_changed', ?)`,
      [user.id, user.id, user.id, JSON.stringify({ sessionsRevoked: revoked.affectedRows })],
    );

    await connection.commit();
    return { outcome: "updated", sessionsRevoked: revoked.affectedRows };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function sessionDigest(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export async function createSession(userId: string, pool = getDatabasePool()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await pool.execute(
    "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? SECOND))",
    [randomUUID(), userId, sessionDigest(token), SESSION_TTL_SECONDS],
  );
  return token;
}

export async function getSessionUser(request: NextRequest, pool: Pool = getDatabasePool()): Promise<AuthUser | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 128) return null;

  const [rows] = await pool.execute<SessionUserRow[]>(
    `SELECT u.id, u.email, u.display_name
       FROM auth_sessions s
       JOIN app_users u ON u.id = s.user_id AND u.is_active = TRUE
       JOIN app_instance i ON i.owner_user_id = u.id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(6)
      LIMIT 1`,
    [sessionDigest(token)],
  );
  const row = rows[0];
  return row ? { id: row.id, email: row.email, displayName: row.display_name } : null;
}

export async function registerOwner(
  input: { email: string; displayName: string; passwordHash: string },
  pool: Pool = getDatabasePool(),
): Promise<{ userId: string; sessionToken: string } | null> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [instanceRows] = await connection.execute<OwnerRow[]>(
      "SELECT owner_user_id FROM app_instance WHERE id = 1 FOR UPDATE",
    );
    if (instanceRows.length !== 1 || instanceRows[0].owner_user_id !== null) {
      await connection.rollback();
      return null;
    }

    const userId = randomUUID();
    await connection.execute(
      "INSERT INTO app_users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)",
      [userId, input.email, input.displayName, input.passwordHash],
    );
    await connection.execute("UPDATE app_instance SET owner_user_id = ? WHERE id = 1", [userId]);

    const sessionToken = randomBytes(32).toString("base64url");
    await connection.execute(
      "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? SECOND))",
      [randomUUID(), userId, sessionDigest(sessionToken), SESSION_TTL_SECONDS],
    );
    await connection.execute(
      "INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action) VALUES (?, ?, 'app_user', ?, 'owner_created')",
      [userId, userId, userId],
    );
    await connection.commit();
    return { userId, sessionToken };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getOwnerStatus(): Promise<boolean> {
  const pool = getDatabasePool();
  const [rows] = await pool.execute<OwnerRow[]>("SELECT owner_user_id FROM app_instance WHERE id = 1");
  return rows.length === 1 && rows[0].owner_user_id !== null;
}

export async function findOwnerByEmail(email: string): Promise<UserRow | null> {
  const pool = getDatabasePool();
  const [rows] = await pool.execute<UserRow[]>(
    `SELECT u.id, u.email, u.display_name, u.password_hash
       FROM app_users u
       JOIN app_instance i ON i.owner_user_id = u.id
      WHERE u.email = ? AND u.is_active = TRUE
      LIMIT 1`,
    [email],
  );
  return rows[0] ?? null;
}

export async function isLoginLocked(email: string): Promise<boolean> {
  const hash = emailDigest(email);
  const [rows] = await getDatabasePool().execute<Array<RowDataPacket & { locked: number }>>(
    "SELECT (locked_until IS NOT NULL AND locked_until > UTC_TIMESTAMP(6)) AS locked FROM auth_login_limits WHERE email_hash = ?",
    [hash],
  );
  return rows[0]?.locked === 1;
}

export async function recordFailedLogin(email: string): Promise<void> {
  const hash = emailDigest(email);
  await getDatabasePool().execute(
    `INSERT INTO auth_login_limits (email_hash, window_started_at, failed_attempts, locked_until)
     VALUES (?, UTC_TIMESTAMP(6), 1, NULL)
     ON DUPLICATE KEY UPDATE
       failed_attempts = IF(window_started_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), 1, LEAST(failed_attempts + 1, 5)),
       locked_until = IF(window_started_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), NULL,
                         IF(failed_attempts >= 5, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), locked_until)),
       window_started_at = IF(window_started_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE), UTC_TIMESTAMP(6), window_started_at)`,
    [hash],
  );
}

export async function clearFailedLogins(email: string): Promise<void> {
  const hash = emailDigest(email);
  await getDatabasePool().execute("DELETE FROM auth_login_limits WHERE email_hash = ?", [hash]);
}

export async function revokeSession(request: NextRequest): Promise<void> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 128) return;
  await getDatabasePool().execute(
    "UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revoked_at IS NULL",
    [sessionDigest(token)],
  );
}
