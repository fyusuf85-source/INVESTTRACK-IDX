import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
export const runtime = "nodejs";
const uuid=/^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const num=/^\d{1,24}(?:\.\d{1,6})?$/;
function asDate(v:unknown):string|null|false { if(!v)return null;if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v?v:false; }

export async function GET(request:NextRequest) {
 try {
  const user=await getSessionUser(request);if(!user)return NextResponse.json({error:"Sesi tidak ditemukan."},{status:401});
  const [dividends]=await getDatabasePool().execute<Array<RowDataPacket&Record<string,unknown>>>(
   "SELECT d.id,d.account_id AS accountId,a.account_label AS accountLabel,sec.name AS securityName,d.stock_id AS stockId,st.ticker,DATE_FORMAT(d.announced_at,'%Y-%m-%d') AS announcedAt,DATE_FORMAT(d.cum_date,'%Y-%m-%d') AS cumDate,DATE_FORMAT(d.ex_date,'%Y-%m-%d') AS exDate,DATE_FORMAT(d.recording_date,'%Y-%m-%d') AS recordingDate,DATE_FORMAT(d.payment_date,'%Y-%m-%d') AS paymentDate,d.eligible_shares AS eligibleShares,CAST(d.dividend_per_share AS CHAR) AS dividendPerShare,CAST(d.gross_amount AS CHAR) AS grossAmount,CAST(d.tax_amount AS CHAR) AS taxAmount,CAST(d.other_charges AS CHAR) AS otherCharges,CAST(d.net_amount AS CHAR) AS netAmount,d.payment_status AS paymentStatus,d.source_label AS sourceLabel,d.note FROM dividend_events d JOIN security_accounts a ON a.id=d.account_id AND a.user_id=d.user_id JOIN securities sec ON sec.id=a.security_id AND sec.user_id=a.user_id JOIN stocks st ON st.id=d.stock_id AND st.user_id=d.user_id WHERE d.user_id=? AND d.payment_status<>'voided' ORDER BY COALESCE(d.payment_date,d.recording_date,d.ex_date,d.cum_date) DESC,d.created_at DESC",
   [user.id]);
  const [stocks]=await getDatabasePool().execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT id,ticker FROM stocks WHERE user_id=? ORDER BY ticker",[user.id]);
  const [accounts]=await getDatabasePool().execute<Array<RowDataPacket&Record<string,unknown>>>("SELECT a.id,a.account_label AS accountLabel,sec.name AS securityName FROM security_accounts a JOIN securities sec ON sec.id=a.security_id AND sec.user_id=a.user_id WHERE a.user_id=? AND a.is_active=TRUE ORDER BY sec.name,a.account_label",[user.id]);
  return NextResponse.json({dividends,stocks,accounts});
 } catch { return NextResponse.json({error:"Data dividen belum dapat dimuat."},{status:503}); }
}

export async function POST(request:NextRequest) {
 if(!isSameOriginRequest(request))return NextResponse.json({error:"Permintaan tidak valid."},{status:403});
 let user;try{user=await getSessionUser(request);}catch{return NextResponse.json({error:"Database belum tersedia."},{status:503});}
 if(!user)return NextResponse.json({error:"Sesi tidak ditemukan."},{status:401});
 let body:unknown;try{body=await request.json();}catch{return NextResponse.json({error:"Format data tidak valid."},{status:400});}
 if(!body||typeof body!=="object")return NextResponse.json({error:"Isi data dividen."},{status:400});
 const x=body as Record<string,unknown>,accountId=typeof x.accountId==="string"?x.accountId:"",stockId=typeof x.stockId==="string"?x.stockId:"";
 const amount=(k:string)=>x[k]===""||x[k]==null?null:(typeof x[k]==="string"&&num.test(x[k])?x[k]:false);
 const eligible=amount("eligibleShares"),dps=amount("dividendPerShare"),gross=amount("grossAmount"),tax=amount("taxAmount"),other=amount("otherCharges");
 const dateFields=["announcedAt","cumDate","exDate","recordingDate","paymentDate"],dates=Object.fromEntries(dateFields.map(k=>[k,asDate(x[k])]));
 const status=x.paymentStatus==="pending"?"pending":x.paymentStatus==="paid"?"paid":null,note=typeof x.note==="string"?x.note.trim():"",idem=request.headers.get("idempotency-key")??"";
 if(!uuid.test(accountId)||!uuid.test(stockId)||!uuid.test(idem)||!status||note.length>1000||[eligible,dps,gross,tax,other].some(v=>v===false)||dateFields.some(k=>dates[k]===false))return NextResponse.json({error:"Periksa akun, saham, tanggal, jumlah, dan status pembayaran."},{status:400});
 let net:Decimal;try{if(typeof x.netAmount==="string"&&num.test(x.netAmount))net=new Decimal(x.netAmount);else if(gross&&tax!==false&&other!==false&&gross!==null&&tax!==null&&other!==null)net=new Decimal(gross).minus(tax).minus(other);else throw Error();if(net.isNegative()||(status==="paid"&&net.isZero()))throw Error();}catch{return NextResponse.json({error:"Isi dividen bersih atau lengkapi nilai bruto, pajak, dan biaya; pembayaran harus lebih dari nol."},{status:400});}
 const nonnegative=[eligible,dps,gross,tax,other].every(v=>typeof v!=="string"||!new Decimal(v).isNegative());if(!nonnegative)return NextResponse.json({error:"Nilai dividen tidak boleh negatif."},{status:400});
 const conn=await getDatabasePool().getConnection();
 try{
  await conn.beginTransaction();
  const [a]=await conn.execute<RowDataPacket[]>("SELECT id FROM security_accounts WHERE id=? AND user_id=? AND is_active=TRUE FOR UPDATE",[accountId,user.id]);
  const [s]=await conn.execute<RowDataPacket[]>("SELECT id FROM stocks WHERE id=? AND user_id=? FOR UPDATE",[stockId,user.id]);
  if(!a.length||!s.length){await conn.rollback();return NextResponse.json({error:"Akun atau saham tidak ditemukan."},{status:404});}
  const [dupe]=await conn.execute<Array<RowDataPacket&{id:string}>>("SELECT id FROM dividend_events WHERE user_id=? AND idempotency_key=?",[user.id,idem]);
  if(dupe[0]){await conn.rollback();return NextResponse.json({dividendId:dupe[0].id,duplicate:true});}
  const id=randomUUID();let cashId:number|null=null;
  if(status==="paid"){
   const [cash]=await conn.execute<ResultSetHeader>("INSERT INTO cash_flow_events (public_id,user_id,account_id,idempotency_key,event_type,occurred_at,amount,cash_delta,external_flow_delta,note) VALUES (?,?,?,?,'other_income',COALESCE(?,UTC_TIMESTAMP(6)),?,?,0,?)",
    [randomUUID(),user.id,accountId,randomUUID(),dates.paymentDate?dates.paymentDate+" 00:00:00":null,net.toFixed(6),net.toFixed(6),"Dividen "+stockId+"; "+(note||"pembayaran dividen")]);cashId=cash.insertId;
  }
  await conn.execute("INSERT INTO dividend_events (id,user_id,account_id,stock_id,idempotency_key,announced_at,cum_date,ex_date,recording_date,payment_date,eligible_shares,dividend_per_share,gross_amount,tax_amount,other_charges,net_amount,payment_status,cash_flow_event_id,source_label,note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  [id,user.id,accountId,stockId,idem,dates.announcedAt,dates.cumDate,dates.exDate,dates.recordingDate,dates.paymentDate,typeof eligible==="string"?eligible:null,typeof dps==="string"?dps:null,typeof gross==="string"?gross:null,typeof tax==="string"?tax:null,typeof other==="string"?other:null,net.toFixed(6),status,cashId,typeof x.sourceLabel==="string"?x.sourceLabel.slice(0,255):null,note||null]);
  await conn.execute("INSERT INTO audit_events (user_id,actor_user_id,entity_type,entity_id,action,after_state) VALUES (?,?, 'dividend', ?, 'created', ?)",[user.id,user.id,id,JSON.stringify({accountId,stockId,...x,netAmount:net.toFixed(6),cashFlowEventId:cashId})]);
  await conn.commit();return NextResponse.json({dividendId:id,duplicate:false},{status:201});
 }catch{await conn.rollback();return NextResponse.json({error:"Dividen belum dapat disimpan."},{status:503});}finally{conn.release();}
}
