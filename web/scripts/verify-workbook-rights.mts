import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; }
const pool = getDatabasePool();
try {
  const [[owner]] = await pool.query<Array<RowDataPacket & { owner_user_id: string }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  const [[migration]] = await pool.execute<Array<RowDataPacket & { n: number }>>("SELECT COUNT(*) AS n FROM schema_migrations WHERE version='0006_rights_basis'");
  const [issues] = await pool.execute<Array<RowDataPacket & Record<string, unknown>>>(
    `SELECT r.id,r.issue_name AS issueName,r.status,COUNT(e.id) AS eventCount,
            CAST(COALESCE(SUM(e.right_quantity),0) AS CHAR) AS remainingRights,
            CAST(COALESCE(SUM(e.basis_delta),0) AS CHAR) AS remainingRightsBasis,
            CAST(COALESCE(SUM(e.realized_pl),0) AS CHAR) AS realizedRightsPl
       FROM rights_issues r LEFT JOIN rights_events e ON e.user_id=r.user_id AND e.rights_issue_id=r.id AND e.status='posted'
      WHERE r.user_id=? AND r.source_label LIKE 'Impor workbook %' GROUP BY r.id`, [owner.owner_user_id]);
  const [[trade]] = await pool.execute<Array<RowDataPacket & { shares: string; basis: string; hpp: string }>>(
    `SELECT CAST(p.quantity_shares AS CHAR) AS shares,CAST(p.total_cost_basis AS CHAR) AS basis,
            CAST(ex.cost_basis_sold AS CHAR) AS hpp FROM stock_positions p JOIN stocks s ON s.id=p.stock_id AND s.user_id=p.user_id
       JOIN security_accounts a ON a.id=p.account_id AND a.user_id=p.user_id JOIN securities sec ON sec.id=a.security_id AND sec.user_id=a.user_id
       LEFT JOIN stock_trades ex ON ex.user_id=p.user_id AND ex.entry_kind='right_exercise' AND ex.stock_id=p.stock_id AND ex.account_id=p.account_id
      WHERE p.user_id=? AND s.ticker='ENRG' AND sec.name='KB Valbury' LIMIT 1`, [owner.owner_user_id]);
  console.log(JSON.stringify({ migrationApplied: Number(migration.n) === 1, workbookRightsIssues: issues, ENRGPosition: trade }, null, 2));
} finally { await pool.end(); }
