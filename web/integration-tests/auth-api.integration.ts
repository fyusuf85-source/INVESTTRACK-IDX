import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { NextRequest, type NextResponse } from "next/server";
import { resetTestDatabase } from "./helpers";
import { POST as setupRoute } from "../src/app/api/auth/setup/route";
import { POST as loginRoute } from "../src/app/api/auth/login/route";
import { GET as meRoute } from "../src/app/api/auth/me/route";
import { POST as changePasswordRoute } from "../src/app/api/auth/change-password/route";
import { GET as dashboardRoute } from "../src/app/api/dashboard/route";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const ORIGIN = "http://localhost:3000";
const SETUP_TOKEN = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OWNER_EMAIL = "owner@example.com";
const OWNER_NAME = "Pemilik Test";
const INITIAL_PASSWORD = "kata sandi awal 123";
const NEW_PASSWORD = "kata sandi baru 456";

type JsonBody = Record<string, unknown>;

function apiRequest(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    rawBody?: string;
  } = {},
): NextRequest {
  const headers: Record<string, string> = {};
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.cookie) headers.cookie = `investtrack_session=${options.cookie}`;
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers["content-type"] = "application/json";
  }
  return new NextRequest(`${ORIGIN}${path}`, {
    method: options.method ?? (options.body !== undefined || options.rawBody !== undefined ? "POST" : "GET"),
    headers,
    ...(options.rawBody !== undefined
      ? { body: options.rawBody }
      : options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
  });
}

function sessionCookie(response: NextResponse): string {
  const cookie = response.cookies.get("investtrack_session")?.value;
  assert.ok(cookie, "respons autentikasi harus menetapkan cookie sesi");
  return cookie;
}

async function json(response: Response): Promise<JsonBody> {
  return (await response.json()) as JsonBody;
}

if (!testDatabaseUrl) {
  test(
    "integration test API dilewati",
    { skip: "TEST_DATABASE_URL belum diset. Jalankan npm run test:integration." },
    () => {},
  );
} else {
  let pool: Pool | undefined;

  function database(): Pool {
    if (!pool) throw new Error("Database test belum siap.");
    return pool;
  }
  let ownerCookie = "";
  let secondCookie = "";

  before(async () => {
    await resetTestDatabase(testDatabaseUrl);
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.SETUP_TOKEN = SETUP_TOKEN;
    process.env.APP_ORIGIN = ORIGIN;
    const { getDatabasePool } = await import("../src/lib/db");
    pool = getDatabasePool();
  });

  after(async () => {
    await pool?.end();
  });

  test("setup menolak kunci salah lalu membuat pemilik dengan kunci valid", async () => {
    const rejected = await setupRoute(
      apiRequest("/api/auth/setup", {
        body: {
          email: OWNER_EMAIL,
          displayName: OWNER_NAME,
          password: INITIAL_PASSWORD,
          setupToken: "x".repeat(SETUP_TOKEN.length),
        },
      }),
    );
    assert.equal(rejected.status, 403);
    const [[beforeCount]] = await database().execute<Array<RowDataPacket & { n: number }>>(
      "SELECT COUNT(*) AS n FROM app_users",
    );
    assert.equal(Number(beforeCount.n), 0);

    const created = await setupRoute(
      apiRequest("/api/auth/setup", {
        body: {
          email: OWNER_EMAIL,
          displayName: OWNER_NAME,
          password: INITIAL_PASSWORD,
          setupToken: SETUP_TOKEN,
        },
      }),
    );
    assert.equal(created.status, 201);
    ownerCookie = sessionCookie(created);

    const me = await meRoute(apiRequest("/api/auth/me", { cookie: ownerCookie }));
    assert.equal(me.status, 200);
    const body = await json(me);
    const user = body.user as JsonBody;
    assert.equal(typeof user.id, "string");
    assert.equal(user.email, OWNER_EMAIL);
    assert.equal(user.displayName, OWNER_NAME);
  });

  test("login menolak origin asing dan kata sandi salah, lalu menerima kredensial benar", async () => {
    const crossOrigin = await loginRoute(
      apiRequest("/api/auth/login", {
        origin: "http://evil.example",
        body: { email: OWNER_EMAIL, password: INITIAL_PASSWORD },
      }),
    );
    assert.equal(crossOrigin.status, 403);

    const wrongPassword = await loginRoute(
      apiRequest("/api/auth/login", {
        body: { email: OWNER_EMAIL, password: "kata sandi salah" },
      }),
    );
    assert.equal(wrongPassword.status, 401);

    const loggedIn = await loginRoute(
      apiRequest("/api/auth/login", {
        body: { email: OWNER_EMAIL, password: INITIAL_PASSWORD },
      }),
    );
    assert.equal(loggedIn.status, 200);
    secondCookie = sessionCookie(loggedIn);
    assert.notEqual(secondCookie, ownerCookie);

    const anonymousMe = await meRoute(apiRequest("/api/auth/me"));
    assert.equal(anonymousMe.status, 401);
  });

  test("API portofolio menolak permintaan tanpa sesi", async () => {
    const anonymous = await dashboardRoute(apiRequest("/api/dashboard"));
    assert.equal(anonymous.status, 401);

    const authorized = await dashboardRoute(apiRequest("/api/dashboard", { cookie: ownerCookie }));
    assert.equal(authorized.status, 200);
    const body = await json(authorized);
    const summary = body.summary as JsonBody;
    assert.equal(typeof summary.totalAssets, "string");
    assert.equal(typeof summary.openPositions, "number");
  });

  test("ubah kata sandi menolak sesi kosong, kata sandi salah, dan input tidak valid", async () => {
    const anonymous = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        body: { currentPassword: INITIAL_PASSWORD, newPassword: NEW_PASSWORD },
      }),
    );
    assert.equal(anonymous.status, 401);

    const wrongOrigin = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        origin: "http://evil.example",
        cookie: ownerCookie,
        body: { currentPassword: INITIAL_PASSWORD, newPassword: NEW_PASSWORD },
      }),
    );
    assert.equal(wrongOrigin.status, 403);

    const wrongCurrent = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        cookie: ownerCookie,
        body: { currentPassword: "kata sandi salah", newPassword: NEW_PASSWORD },
      }),
    );
    assert.equal(wrongCurrent.status, 401);

    const tooShort = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        cookie: ownerCookie,
        body: { currentPassword: INITIAL_PASSWORD, newPassword: "pendek" },
      }),
    );
    assert.equal(tooShort.status, 400);

    const samePassword = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        cookie: ownerCookie,
        body: { currentPassword: INITIAL_PASSWORD, newPassword: INITIAL_PASSWORD },
      }),
    );
    assert.equal(samePassword.status, 400);

    const malformed = await changePasswordRoute(
      apiRequest("/api/auth/change-password", { cookie: ownerCookie, rawBody: "{" }),
    );
    assert.equal(malformed.status, 400);
  });

  test("ubah kata sandi memperbarui kredensial dan mencabut sesi lain", async () => {
    const response = await changePasswordRoute(
      apiRequest("/api/auth/change-password", {
        cookie: ownerCookie,
        body: { currentPassword: INITIAL_PASSWORD, newPassword: NEW_PASSWORD },
      }),
    );
    assert.equal(response.status, 200);
    const result = await json(response);
    assert.equal(result.status, "ok");
    assert.equal(result.sessionsRevoked, 1);

    const currentSession = await meRoute(apiRequest("/api/auth/me", { cookie: ownerCookie }));
    assert.equal(currentSession.status, 200);

    const revokedSession = await meRoute(apiRequest("/api/auth/me", { cookie: secondCookie }));
    assert.equal(revokedSession.status, 401);

    const oldPassword = await loginRoute(
      apiRequest("/api/auth/login", {
        body: { email: OWNER_EMAIL, password: INITIAL_PASSWORD },
      }),
    );
    assert.equal(oldPassword.status, 401);

    const newPassword = await loginRoute(
      apiRequest("/api/auth/login", {
        body: { email: OWNER_EMAIL, password: NEW_PASSWORD },
      }),
    );
    assert.equal(newPassword.status, 200);
    sessionCookie(newPassword);

    const [auditRows] = await database().execute<
      Array<RowDataPacket & { action: string; after_state: unknown }>
    >(
      "SELECT action, after_state FROM audit_events WHERE entity_type = 'app_user' AND action = 'password_changed' ORDER BY id DESC LIMIT 1",
    );
    assert.equal(auditRows.length, 1);
    assert.equal(auditRows[0].action, "password_changed");
    const afterState =
      typeof auditRows[0].after_state === "string"
        ? JSON.parse(auditRows[0].after_state)
        : auditRows[0].after_state;
    assert.deepEqual(afterState, { sessionsRevoked: 1 });

    const [[user]] = await database().execute<Array<RowDataPacket & { password_hash: string }>>(
      "SELECT password_hash FROM app_users WHERE email = ?",
      [OWNER_EMAIL],
    );
    assert.match(user.password_hash, /^scrypt\$/);
    assert.ok(!user.password_hash.includes(INITIAL_PASSWORD));
  });
}
