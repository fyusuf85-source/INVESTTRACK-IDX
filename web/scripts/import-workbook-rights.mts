import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(webRoot);
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; }
const source = JSON.parse(await readFile(join(root, ".local", "workbook-import-data.json"), "utf8")) as { source: string; rightsEvents: Array<{ sourceRow: number; dateJakarta: string; security: string; ticker: string; type: string; quantity: string; price: string | null; cashOut: string; cashInNet: string; sharesIssued: string }> };
const sourceHash = createHash("sha256").update(await readFile(join(root, "Jurnal_Saham_IDX (1).xlsx"))).digest("hex");
const hashUuid = (key: string) => { const b = createHash("sha256").update(`${sourceHash}:${key}`).digest().subarray(0, 16); b[6] = (b[6] & 15) | 80; b[8] = (b[8] & 63) | 128; const h = b.toString("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`; };
const toUtc = (v: string) => new Date(`${v.replace(" ", "T")}+07:00`).toISOString().replace("T", " ").replace(/(\.\d{3})Z$/, "$1000");
const applying = process.argv.includes("--apply");
const pool = getDatabasePool();
const conn = await pool.getConnection();
try {
  const rows = source.rightsEvents.filter((row) => row.ticker === "ENRG" && row.security === "KB Valbury");
  if (rows.length !== 4) throw new Error("Empat event HMETD ENRG di workbook tidak ditemukan.");
  const [[owner]] = await conn.query<Array<RowDataPacket & { owner_user_id: string | null }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  if (!owner?.owner_user_id) throw new Error("Owner aplikasi belum ditemukan.");
  const userId = owner.owner_user_id;
  const [[existing]] = await conn.execute<Array<RowDataPacket & { id: string }>>("SELECT id FROM rights_issues WHERE user_id=? AND source_label=? LIMIT 1", [userId, `Impor workbook ${source.source} · hash ${sourceHash.slice(0, 12)}`]);
  if (existing) throw new Error("Event HMETD workbook sudah pernah dimasukkan ke ledger.");
  const [[stock]] = await conn.execute<Array<RowDataPacket & { id: string }>>("SELECT id FROM stocks WHERE user_id=? AND ticker='ENRG'", [userId]);
  const [[account]] = await conn.execute<Array<RowDataPacket & { id: string }>>("SELECT a.id FROM security_accounts a JOIN securities s ON s.id=a.security_id AND s.user_id=a.user_id WHERE a.user_id=? AND s.name='KB Valbury' ORDER BY a.created_at LIMIT 1", [userId]);
  if (!stock?.id || !account?.id) throw new Error("Saham ENRG atau akun KB Valbury tidak ditemukan.");
  const issueId = randomUUID();
  const [[exerciseTrade]] = await conn.execute<Array<RowDataPacket & { id: string }>>("SELECT id FROM stock_trades WHERE user_id=? AND entry_kind='right_exercise' AND note LIKE '%Transaksi RI baris 5%' LIMIT 1", [userId]);
  if (!exerciseTrade?.id) throw new Error("Entry tebus HMETD pada ledger saham tidak ditemukan.");
  const eventData = rows.map((row) => {
    const kind = row.type === "Terima hak" ? "received" : row.type === "Beli HMETD" ? "purchased" : row.type === "Jual HMETD" ? "sold" : row.type === "Tebus" ? "exercised" : null;
    if (!kind) throw new Error(`Tipe RI tidak dikenal di baris ${row.sourceRow}.`);
    const quantity = Number(row.quantity);
    const signed = kind === "sold" || kind === "exercised" ? -quantity : quantity;
    const cash = kind === "purchased" ? -Number(row.cashOut) : kind === "sold" ? Number(row.cashInNet) : kind === "exercised" ? -Number(row.cashOut) : 0;
    return { row, kind, signed, cash };
  });
  const preview = { status: applying ? "applying" : "preview", source: source.source, issueName: "ENRG HMETD Oktober 2026", assumedRatio: "1:1 inferred from 450 eligible shares and 450 rights received after 2:1 reverse split", subscriptionPrice: "310", events: eventData.map((item) => ({ sourceRow: item.row.sourceRow, type: item.row.type, quantity: item.signed, cashDelta: item.cash })), cashFlowsNotDuplicated: true };
  if (!applying) { console.log(JSON.stringify(preview, null, 2)); process.exitCode = 0; }
  else {
    await conn.beginTransaction();
    await conn.execute(`INSERT INTO rights_issues (id,user_id,stock_id,issue_name,old_shares_ratio,new_shares_ratio,subscription_price,recording_date,distribution_date,subscription_deadline,source_label,note,status)
      VALUES (?,?,?,?,1,1,310,'2026-10-08','2026-10-08','2026-10-20',?,?, 'draft')`, [issueId, userId, stock.id, "ENRG HMETD Oktober 2026", `Impor workbook ${source.source} · hash ${sourceHash.slice(0, 12)}`, "Rasio 1:1 merupakan inferensi: posisi eligible 450 lembar setelah reverse split dan workbook mencatat hak diterima 450. Verifikasi terhadap prospektus; event mentah dipertahankan sesuai workbook."]);
    await conn.execute(`INSERT INTO rights_entitlements (user_id,rights_issue_id,account_id,eligible_shares,entitlement_exact,entitlement_shares,fractional_entitlement,entitlement_as_of)
      VALUES (?,?,?,450,450,450,0,?)`, [userId, issueId, account.id, toUtc(rows[0].dateJakarta)]);
    for (const item of eventData) {
      await conn.execute(`INSERT INTO rights_events (public_id,user_id,rights_issue_id,account_id,idempotency_key,event_type,occurred_at,right_quantity,cash_delta,linked_stock_trade_id,note)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [randomUUID(), userId, issueId, account.id, hashUuid(`workbook-ri:${item.row.sourceRow}`), item.kind, toUtc(item.row.dateJakarta), item.signed, item.cash, item.kind === "exercised" ? exerciseTrade.id : null, `Impor ${source.source}, sheet Transaksi RI baris ${item.row.sourceRow}; nilai kas sudah tercatat pada ledger arus kas/saham. ${item.kind === "exercised" ? "Penebusan terhubung ke entry saham hasil tebus." : ""}`]);
    }
    await conn.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state,reason) VALUES (?,?, 'rights_issue', ?, 'imported', ?, 'Workbook events imported with inferred ratio; cash ledgers are not duplicated')", [userId, userId, issueId, JSON.stringify(preview)]);
    await conn.commit();
    console.log(JSON.stringify({ ...preview, status: "imported", issueId }));
  }
} catch (error) {
  await conn.rollback();
  throw error;
} finally { conn.release(); await pool.end(); }
