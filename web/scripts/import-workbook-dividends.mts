import { createHash,randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join,dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";
const webRoot=dirname(dirname(fileURLToPath(import.meta.url))),root=dirname(webRoot);
for(const line of (await readFile(join(webRoot,".env.local"),"utf8")).split(/\r?\n/)){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
const workbook=JSON.parse(await readFile(join(root,".local","workbook-import-data.json"),"utf8")) as {source:string;dividends:Array<{sourceRow:number;dateJakarta:string;security:string;ticker:string;netAmount:string;note:string|null}>};
const sourceHash=createHash("sha256").update(await readFile(join(root,"Jurnal_Saham_IDX (1).xlsx"))).digest("hex");
const uuid=(key:string)=>{const b=createHash("sha256").update(sourceHash+key).digest().subarray(0,16);b[6]=(b[6]&15)|80;b[8]=(b[8]&63)|128;const h=b.toString("hex");return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);};
const db=getDatabasePool(),conn=await db.getConnection();
try{
 const [[owner]]=await conn.query<Array<RowDataPacket&{owner_user_id:string|null}>>("SELECT owner_user_id FROM app_instance WHERE id=1");if(!owner?.owner_user_id)throw Error("Owner tidak ditemukan.");
 const userId=owner.owner_user_id;await conn.beginTransaction();let imported=0;
 for(const row of workbook.dividends){
  const label="Impor workbook "+workbook.source+" · sheet Dividen baris "+row.sourceRow;
  const [[exists]]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT id FROM dividend_events WHERE user_id=? AND source_label=? LIMIT 1",[userId,label]);if(exists)continue;
  const [[account]]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT a.id FROM security_accounts a JOIN securities s ON s.id=a.security_id AND s.user_id=a.user_id WHERE a.user_id=? AND s.name=? AND a.account_label='Akun online (Workbook)' LIMIT 1",[userId,row.security]);
  const [[stock]]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT id FROM stocks WHERE user_id=? AND ticker=?",[userId,row.ticker]);
  if(!account?.id||!stock?.id)throw Error("Akun atau saham workbook tidak ditemukan pada baris "+row.sourceRow+".");
  const [[cash]]=await conn.execute<Array<RowDataPacket&{id:number}>>("SELECT id FROM cash_flow_events WHERE user_id=? AND account_id=? AND event_type='other_income' AND note LIKE ?",[userId,account?.id,"%sheet Dividen baris "+row.sourceRow+".%"]);
  if(!cash?.id)throw Error("Arus kas dividen workbook tidak ditemukan pada baris "+row.sourceRow+".");
  await conn.execute("INSERT INTO dividend_events (id,user_id,account_id,stock_id,idempotency_key,payment_date,net_amount,payment_status,cash_flow_event_id,source_label,note) VALUES (?,?,?,?,?,?,?,'paid',?,?,?)",
   [randomUUID(),userId,account.id,stock.id,uuid("dividend:"+row.sourceRow),row.dateJakarta.slice(0,10),row.netAmount,cash.id,label,[row.note,"Data sumber hanya berisi dividen bersih; bruto/pajak/DPS tidak tersedia."].filter(Boolean).join(" ")]);
  imported++;
 }
 await conn.commit();console.log(JSON.stringify({status:"imported",records:imported,source:workbook.source,cashFlowsNotDuplicated:true}));
}catch(e){await conn.rollback();throw e;}finally{conn.release();await db.end();}
