import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const pool = getDatabasePool();
const [[owner]] = await pool.query<Array<RowDataPacket & { owner_user_id: string }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
const userId = owner.owner_user_id;

const [rightsIssues] = await pool.execute<Array<RowDataPacket & { id: string; issue_name: string; status: string; remaining: string; basis: string }>>(
  `SELECT r.id, r.issue_name AS issue_name, r.status, CAST(COALESCE(SUM(e.right_quantity),0) AS CHAR) AS remaining,
          CAST(COALESCE(SUM(e.basis_cost_used),0) AS CHAR) AS basis
     FROM rights_issues r LEFT JOIN rights_events e ON e.user_id=r.user_id AND e.rights_issue_id=r.id AND e.status='posted'
    WHERE r.user_id=? GROUP BY r.id, r.issue_name, r.status`,
  [userId],
);

const [events] = await pool.execute<Array<RowDataPacket & { event_type: string; quantity: string; basis: string; realized_pl: string; occurred_at: string }>>(
  `SELECT event_type, CAST(right_quantity AS CHAR) AS quantity, CAST(basis_cost_used AS CHAR) AS basis, CAST(realized_pl AS CHAR) AS realized_pl,
          DATE_FORMAT(occurred_at,'%Y-%m-%d %H:%i') AS occurred_at
     FROM rights_events e JOIN rights_issues r ON r.id=e.rights_issue_id AND r.user_id=e.user_id
    WHERE e.user_id=? ORDER BY occurred_at DESC, e.id DESC`,
  [userId],
);

const [positions] = await pool.execute<Array<RowDataPacket & { ticker: string; qty: string; basis: string }>>(
  `SELECT st.ticker, CAST(p.quantity_shares AS CHAR) AS qty, CAST(p.total_cost_basis AS CHAR) AS basis
     FROM stock_positions p JOIN stocks st ON st.id=p.stock_id
    WHERE p.user_id=? AND p.quantity_shares > 0`,
  [userId],
);

const [performance] = await pool.execute<Array<RowDataPacket & { modified_dietz: string; period_from: string; period_to: string }>>(
  `SELECT CAST(re.modified_dietz AS CHAR) AS modified_dietz, DATE_FORMAT(s.snapshot_at,'%Y-%m-%d') AS period_from, DATE_FORMAT(e.snapshot_at,'%Y-%m-%d') AS period_to
     FROM portfolio_snapshots s JOIN portfolio_snapshots e ON e.user_id=s.user_id AND e.id < s.id
    WHERE s.user_id=? ORDER BY s.snapshot_at DESC, s.id DESC LIMIT 1`,
  [userId],
);

console.log(JSON.stringify({ rightsIssues, events, positions, performance }, null, 2));
await pool.end();
