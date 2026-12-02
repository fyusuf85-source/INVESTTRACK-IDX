import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RowDataPacket } from 'mysql2/promise';
import { getDatabasePool } from '@/lib/db';
const webRoot=dirname(dirname(fileURLToPath(import.meta.url)));
for(const line of (await readFile(join(webRoot,'.env.local'),'utf8')).split(/\r?\n/)){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
const db=getDatabasePool();
try{
 const [[owner]]=await db.query<Array<RowDataPacket&{owner_user_id:string}>>('SELECT owner_user_id FROM app_instance WHERE id=1');
 const userId=owner.owner_user_id;
 const [counts]=await db.execute<Array<RowDataPacket&{entry_kind:string;side:string;n:number}>>('SELECT entry_kind,side,COUNT(*) AS n FROM stock_trades WHERE user_id=? GROUP BY entry_kind,side ORDER BY entry_kind,side',[userId]);
 const [balances]=await db.execute<Array<RowDataPacket&{securityName:string;accountLabel:string;systemCash:string}>>(`SELECT s.name AS securityName,a.account_label AS accountLabel,CAST(COALESCE(cf.cash,0)+COALESCE(st.cash,0) AS CHAR) AS systemCash FROM security_accounts a JOIN securities s ON s.id=a.security_id AND s.user_id=a.user_id LEFT JOIN (SELECT account_id,SUM(cash_delta) cash FROM cash_flow_events WHERE user_id=? AND status='posted' GROUP BY account_id) cf ON cf.account_id=a.id LEFT JOIN (SELECT account_id,SUM(cash_delta) cash FROM stock_trades WHERE user_id=? AND status='posted' GROUP BY account_id) st ON st.account_id=a.id WHERE a.user_id=? ORDER BY s.name`,[userId,userId,userId]);
 const [positions]=await db.execute<Array<RowDataPacket&{securityName:string;ticker:string;shares:string;totalCostBasis:string}>>(`SELECT s.name AS securityName,st.ticker,CAST(p.quantity_shares AS CHAR) AS shares,CAST(p.total_cost_basis AS CHAR) AS totalCostBasis FROM stock_positions p JOIN security_accounts a ON a.id=p.account_id AND a.user_id=p.user_id JOIN securities s ON s.id=a.security_id AND s.user_id=a.user_id JOIN stocks st ON st.id=p.stock_id AND st.user_id=p.user_id WHERE p.user_id=? ORDER BY s.name,st.ticker`,[userId]);
 const [[sale]]=await db.execute<Array<RowDataPacket&{quantity:string;hpp:string;realized:string}>>(`SELECT CAST(quantity_shares AS CHAR) quantity,CAST(cost_basis_sold AS CHAR) hpp,CAST(realized_pl AS CHAR) realized FROM stock_trades WHERE user_id=? AND note LIKE '%sheet Transaksi baris 261.%'`,[userId]);
 const [[migration]]=await db.execute<Array<RowDataPacket&{n:number}>>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version=?',['0005_import_opening_positions']);
 const [[batch]]=await db.execute<Array<RowDataPacket&{n:number}>>('SELECT COUNT(*) AS n FROM workbook_import_batches WHERE user_id=?',[userId]);
 const [[cashCount]]=await db.execute<Array<RowDataPacket&{n:number}>>('SELECT COUNT(*) AS n FROM cash_flow_events WHERE user_id=?',[userId]);
 console.log(JSON.stringify({migrationApplied:Number(migration.n)===1,importBatches:batch.n,tradeEntries:counts,cashFlowEvents:cashCount.n,systemCash:balances,openPositions:positions,ENRGWorkbookSaleHPP:sale},null,2));
}finally{await db.end();}
