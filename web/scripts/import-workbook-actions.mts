import {createHash,randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import type {RowDataPacket} from "mysql2/promise";
import {getDatabasePool} from "@/lib/db";

const webRoot=dirname(dirname(fileURLToPath(import.meta.url))),root=dirname(webRoot);
for(const line of (await readFile(join(webRoot,".env.local"),"utf8")).split(/\r?\n/)){const m=line.match(/^([A-Z0-9_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}
const workbook=JSON.parse(await readFile(join(root,".local","workbook-import-data.json"),"utf8")) as {source:string;corporateActions:Array<{sourceRow:number;effectiveDate:string;ticker:string;type:string;oldRatio:string;newRatio:string;note:string|null}>};
const hash=createHash("sha256").update(await readFile(join(root,"Jurnal_Saham_IDX (1).xlsx"))).digest("hex");
const db=getDatabasePool(),conn=await db.getConnection();
try{
 const [[owner]]=await conn.query<Array<RowDataPacket&{owner_user_id:string|null}>>("SELECT owner_user_id FROM app_instance WHERE id=1");if(!owner?.owner_user_id)throw Error("Owner tidak ditemukan.");
 await conn.beginTransaction();let imported=0;
 for(const row of workbook.corporateActions){
  const label=`Impor workbook ${workbook.source} · sheet Aksi Korporasi baris ${row.sourceRow}`;
  const [[existing]]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT id FROM corporate_action_events WHERE user_id=? AND source_label=? LIMIT 1",[owner.owner_user_id,label]);if(existing)continue;
  const [[stock]]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT id FROM stocks WHERE user_id=? AND ticker=?",[owner.owner_user_id,row.ticker]);if(!stock)throw Error("Saham "+row.ticker+" tidak ditemukan.");
  const id=randomUUID(),note=[row.note,"Riwayat transaksi pada impor workbook telah dinormalisasi ke basis saham pasca reverse split; aksi ini dicatat sebagai riwayat dan tidak membuat penyesuaian posisi kedua kali.","Hash workbook: "+hash].filter(Boolean).join(" ");
  await conn.execute("INSERT INTO corporate_action_events (id,user_id,stock_id,action_type,effective_date,old_ratio,new_ratio,source_label,note,status) VALUES (?,?,?,?,?,?,?,?,?,'applied')",[id,owner.owner_user_id,stock.id,"reverse_split",row.effectiveDate.slice(0,10),row.oldRatio,row.newRatio,label,note]);imported++;
 }
 await conn.commit();console.log(JSON.stringify({status:"imported",records:imported,source:workbook.source,positionsAdjusted:false}));
}catch(e){await conn.rollback();throw e;}finally{conn.release();await db.end();}
