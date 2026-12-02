import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import Decimal from "decimal.js";
import { getDatabasePool } from "@/lib/db";
import { replayRightsLedger } from "@/domain/rights-ledger";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const pool = getDatabasePool();
const connection = await pool.getConnection();

try {
  await connection.beginTransaction();
  const [[owner]] = await connection.query<Array<RowDataPacket & { owner_user_id: string }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  const userId = owner.owner_user_id;

  const [issues] = await connection.execute<Array<RowDataPacket & { id: string; status: string }>>(
    "SELECT id, status FROM rights_issues WHERE user_id=? AND id='6bf43a04-cf3d-45c4-bf33-b9ce445015ea' FOR UPDATE",
    [userId],
  );
  if (!issues.length) throw new Error("Aksi ENRG HMETD tidak ditemukan");
  const issue = issues[0];

  const [events] = await connection.execute<Array<RowDataPacket & { id: string; event_type: string; occurred_at_iso: string; right_quantity: string; cash_delta: string; basis_delta: string; basis_cost_used: string }>>(
    `SELECT CAST(id AS CHAR) id, event_type, DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') occurred_at_iso,
            CAST(right_quantity AS CHAR) right_quantity, CAST(cash_delta AS CHAR) cash_delta,
            CAST(basis_delta AS CHAR) basis_delta, CAST(basis_cost_used AS CHAR) basis_cost_used
       FROM rights_events WHERE user_id=? AND rights_issue_id=? AND status='posted' ORDER BY occurred_at,id FOR UPDATE`,
    [userId, issue.id],
  );

  const state = replayRightsLedger(events.map((e) => ({
    id: e.id, occurredAt: e.occurred_at_iso, eventType: e.event_type as any,
    rightQuantity: e.right_quantity, cashDelta: e.cash_delta, basisDelta: e.basis_delta, basisCostUsed: e.basis_cost_used,
  })));

  console.log("State HMETD sebelum expire:", state);

  if (new Decimal(state.quantity).gt(0)) {
    const expiredQty = new Decimal(state.quantity);
    const accountId = "903d1144-c946-4f56-9731-0b6d711314e9";
    const publicId = "7a1e09bc-5e4c-4e89-8d19-913bf8b4d8e1";
    const idempotencyKey = "7a1e09bc-5e4c-4e89-8d19-913bf8b4d8e1";
    const occurredAt = "2026-10-19 17:00:00.000000";
    const signedQty = expiredQty.negated();
    const basisCostUsed = new Decimal(state.averageCost).mul(expiredQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const basisDelta = basisCostUsed.negated();
    const realizedPl = basisCostUsed.negated();

    await connection.execute(
      `INSERT INTO rights_events (public_id, user_id, rights_issue_id, account_id, idempotency_key, event_type, occurred_at, right_quantity, cash_delta, basis_delta, basis_cost_used, realized_pl, note)
       VALUES (?, ?, ?, ?, ?, 'expired', ?, ?, 0, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE note=VALUES(note)`,
      [
        publicId, userId, issue.id, accountId, idempotencyKey, occurredAt,
        signedQty.toFixed(8), basisDelta.toFixed(6), basisCostUsed.toFixed(6), realizedPl.toFixed(6),
        "Finalisasi: sisa 50 hak hangus pada batas waktu tebus prospektus (19 Okt 2026)",
      ],
    );
    console.log("Event expired ditambahkan:", { expiredQty: expiredQty.toFixed(6), basisCostUsed: basisCostUsed.toFixed(6), realizedPl: realizedPl.toFixed(6) });
  }

  await connection.execute(
    "UPDATE rights_issues SET status='completed' WHERE user_id=? AND id=?",
    [userId, issue.id],
  );
  console.log("Status rights issue diubah menjadi completed.");

  await connection.commit();
  console.log("P0 ENRG HMETD finalization BERHASIL.");
} catch (err) {
  await connection.rollback();
  console.error("P0 ENRG HMETD finalization GAGAL:", err);
  process.exitCode = 1;
} finally {
  connection.release();
  await pool.end();
}
