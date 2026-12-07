import assert from "node:assert/strict";
import test from "node:test";
import { deriveJobState } from "./jobs";

const now = new Date("2026-12-07T10:00:00.000Z");
const base = { maxAgeHours: 26, now };

function run(status: "running" | "success" | "partial" | "failed") {
  return { status, startedAt: now.toISOString() };
}

test("job tanpa riwayat dianggap belum pernah berjalan", () => {
  assert.equal(
    deriveJobState({ ...base, lastRun: null, lastSuccessAt: null }),
    "never",
  );
});

test("keberhasilan di dalam batas waktu dianggap normal", () => {
  assert.equal(
    deriveJobState({
      ...base,
      lastRun: run("success"),
      lastSuccessAt: new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString(),
    }),
    "ok",
  );
});

test("keberhasilan yang lebih tua dari batas dianggap terlambat", () => {
  assert.equal(
    deriveJobState({
      ...base,
      lastRun: run("success"),
      lastSuccessAt: new Date(now.getTime() - 27 * 60 * 60 * 1000).toISOString(),
    }),
    "late",
  );
});

test("percobaan terakhir yang gagal atau sebagian dilaporkan apa adanya", () => {
  assert.equal(
    deriveJobState({ ...base, lastRun: run("failed"), lastSuccessAt: now.toISOString() }),
    "failed",
  );
  assert.equal(
    deriveJobState({ ...base, lastRun: run("partial"), lastSuccessAt: now.toISOString() }),
    "partial",
  );
  assert.equal(
    deriveJobState({ ...base, lastRun: run("running"), lastSuccessAt: null }),
    "running",
  );
});

test("sukses tanpa catatan keberhasilan dianggap terlambat", () => {
  assert.equal(
    deriveJobState({ ...base, lastRun: run("success"), lastSuccessAt: null }),
    "late",
  );
});

test("batas waktu mengikuti definisi job", () => {
  const lastSuccessAt = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(
    deriveJobState({ ...base, maxAgeHours: 24 * 35, lastRun: run("success"), lastSuccessAt }),
    "ok",
  );
});
