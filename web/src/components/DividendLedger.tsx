"use client";
import { FormEvent,useCallback,useEffect,useState } from "react";
type Account={id:string;accountLabel:string;securityName:string};
type Stock={id:string;ticker:string};
type Dividend={id:string;ticker:string;accountLabel:string;securityName:string;paymentDate:string|null;eligibleShares:number|null;dividendPerShare:string|null;grossAmount:string|null;taxAmount:string|null;otherCharges:string|null;netAmount:string;paymentStatus:string;sourceLabel:string|null;note:string|null};
const fmt=(v:string|null)=>v===null?"—":"Rp"+new Intl.NumberFormat("id-ID",{maximumFractionDigits:0}).format(Number(v));
export function DividendLedger(){
 const [accounts,setAccounts]=useState<Account[]>([]),[stocks,setStocks]=useState<Stock[]>([]),[items,setItems]=useState<Dividend[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const load=useCallback(async()=>{const r=await fetch("/api/dividends",{cache:"no-store"}),d=await r.json() as {error?:string;accounts:Account[];stocks:Stock[];dividends:Dividend[]};if(!r.ok)throw Error(d.error??"Data dividen belum dapat dimuat.");setAccounts(d.accounts);setStocks(d.stocks);setItems(d.dividends);},[]);
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:"Data dividen belum dapat dimuat."));},[load]);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form).entries());setBusy(true);setError("");setMessage("");try{const r=await fetch("/api/dividends",{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({...data,paymentStatus:"paid"})}),d=await r.json() as {error?:string};if(!r.ok)throw Error(d.error??"Dividen belum dapat disimpan.");form.reset();setMessage("Dividen tersimpan dan kas bertambah tepat satu kali.");await load();}catch(err){setError(err instanceof Error?err.message:"Dividen belum dapat disimpan.");}finally{setBusy(false);}}
 return <section className="trade-section"><div className="section-heading"><p className="eyebrow">PENDAPATAN</p><h2>Dividen</h2><p className="intro">Catat jadwal dan penerimaan dividen per akun. Pembayaran bersih masuk ke kas satu kali.</p></div>{error&&<p className="notice error-notice" role="alert">{error}</p>}{message&&<p className="notice" role="status">{message}</p>}
  <div className="dividend-grid"><section className="ledger-panel"><h3>Catat pembayaran</h3><form className="rights-entry-form" onSubmit={submit}>
   <label>Akun<select name="accountId" required defaultValue=""><option value="" disabled>Pilih akun</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.securityName} · {a.accountLabel}</option>)}</select></label>
   <label>Saham<select name="stockId" required defaultValue=""><option value="" disabled>Pilih saham</option>{stocks.map(s=><option key={s.id} value={s.id}>{s.ticker}</option>)}</select></label>
   <div className="field-row"><label>Tanggal cum<input name="cumDate" type="date"/></label><label>Tanggal ex<input name="exDate" type="date"/></label></div>
   <div className="field-row"><label>Tanggal pencatatan<input name="recordingDate" type="date"/></label><label>Tanggal pembayaran<input name="paymentDate" type="date" required/></label></div>
   <div className="field-row"><label>Saham eligible<input name="eligibleShares" type="number" min="0" step="1"/></label><label>Dividen per saham (Rp)<input name="dividendPerShare" type="number" min="0" step="0.000001"/></label></div>
   <label>Dividen bruto (Rp)<input name="grossAmount" type="number" min="0" step="0.01" required/></label>
   <div className="field-row"><label>Pajak (Rp)<input name="taxAmount" type="number" min="0" step="0.01" defaultValue="0" required/></label><label>Biaya lain (Rp)<input name="otherCharges" type="number" min="0" step="0.01" defaultValue="0" required/></label></div>
   <label>Sumber / catatan<input name="note" maxLength={1000}/></label><button className="primary-button" disabled={busy||!accounts.length||!stocks.length}>Simpan dividen</button>
  </form></section>
  <section className="ledger-panel"><h3>Riwayat dividen</h3>{items.length===0?<p className="empty-state">Belum ada pembayaran dividen.</p>:<div className="table-scroll"><table><thead><tr><th>Tanggal bayar</th><th>Saham</th><th>Akun</th><th>Lembar</th><th>DPS</th><th>Bruto</th><th>Pajak</th><th>Bersih</th></tr></thead><tbody>{items.map(x=><tr key={x.id}><td>{x.paymentDate||"—"}</td><td>{x.ticker}</td><td>{x.securityName} · {x.accountLabel}</td><td>{x.eligibleShares?.toLocaleString("id-ID")??"—"}</td><td>{fmt(x.dividendPerShare)}</td><td>{fmt(x.grossAmount)}</td><td>{fmt(x.taxAmount)}</td><td>{fmt(x.netAmount)}{x.sourceLabel&&<small className="price-stamp">{x.sourceLabel}</small>}</td></tr>)}</tbody></table></div>}</section></div>
 </section>;
}
