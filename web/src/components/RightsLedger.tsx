"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type Stock = { id: string; ticker: string; issuerName: string | null };
type Account = { id: string; accountLabel: string; securityName: string };
type Issue = { id: string; ticker: string; issueName: string; oldSharesRatio: string; newSharesRatio: string; subscriptionPrice: string; recordingDate: string | null; entitlementRounding: string; status: string; eventCount: number };
type Entitlement = { accountId: string; accountLabel: string; securityName: string; eligibleShares: number; entitlementExact: string; entitlementShares: number; fractionalEntitlement: string; entitlementAsOf: string };
type Event = { publicId: string; accountLabel: string; securityName: string; eventType: string; occurredAt: string; rightQuantity: string; cashDelta: string; basisCostUsed: string; realizedPl: string; note: string | null };
const eventLabels: Record<string, string> = { received: "Terima hak", purchased: "Beli HMETD", sold: "Jual HMETD", exercised: "Tebus", expired: "Hak hangus" };
const dateTimeLocal = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fmt = (value: string) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Number(value));

export function RightsLedger() {
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [selectedIssue, setSelectedIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async (issueId?: string) => {
    const response = await fetch("/api/rights-issues", { cache: "no-store" });
    const result = await response.json() as { error?: string; issues: Issue[]; stocks: Stock[]; accounts: Account[] };
    if (!response.ok) throw new Error(result.error ?? "Data right issue tidak dapat dimuat.");
    setIssues(result.issues); setStocks(result.stocks); setAccounts(result.accounts);
    const activeId = issueId ?? selectedIssue ?? result.issues[0]?.id ?? "";
    setSelectedIssue(activeId);
    if (activeId) {
      const [eventResponse, entitlementResponse] = await Promise.all([fetch(`/api/rights-issues/${activeId}/events`, { cache: "no-store" }), fetch(`/api/rights-issues/${activeId}/entitlements`, { cache: "no-store" })]);
      const eventResult = await eventResponse.json() as { events?: Event[]; error?: string };
      const entitlementResult = await entitlementResponse.json() as { entitlements?: Entitlement[]; error?: string };
      if (!eventResponse.ok) throw new Error(eventResult.error ?? "Event tidak dapat dimuat.");
      if (!entitlementResponse.ok) throw new Error(entitlementResult.error ?? "Entitlement tidak dapat dimuat.");
      setEvents(eventResult.events ?? []); setEntitlements(entitlementResult.entitlements ?? []);
    } else { setEvents([]); setEntitlements([]); }
  }, [selectedIssue]);

  useEffect(() => { void load().catch((cause) => setError(cause instanceof Error ? cause.message : "Data tidak dapat dimuat.")); }, [load]);

  async function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); setBusy(true); setError(""); setMessage("");
    try {
      const payload = Object.fromEntries(data.entries());
      const response = await fetch("/api/rights-issues", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json() as { issueId?: string; error?: string };
      if (!response.ok || !result.issueId) throw new Error(result.error ?? "Aksi tidak dapat disimpan.");
      form.reset(); await load(result.issueId); setMessage("Aksi right issue tersimpan. Tambahkan event penerimaan HMETD untuk mencatat hak yang dialokasikan.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Aksi tidak dapat disimpan."); }
    finally { setBusy(false); }
  }

  async function submitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); setBusy(true); setError(""); setMessage("");
    try {
      const localDate = String(data.get("occurredAt") ?? "");
      const payload = { accountId: data.get("accountId"), eventType: data.get("eventType"), quantity: data.get("quantity"), cashAmount: data.get("cashAmount") || "0", occurredAt: new Date(localDate).toISOString(), note: data.get("note") };
      const response = await fetch(`/api/rights-issues/${selectedIssue}/events`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify(payload) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Event tidak dapat disimpan.");
      form.reset(); await load(selectedIssue); setMessage("Event HMETD tersimpan.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Event tidak dapat disimpan."); }
    finally { setBusy(false); }
  }

  async function submitExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); setBusy(true); setError(""); setMessage("");
    try {
      const localDate = String(data.get("occurredAt") ?? "");
      const response = await fetch(`/api/rights-issues/${selectedIssue}/exercise`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ accountId: data.get("accountId"), quantity: data.get("quantity"), occurredAt: new Date(localDate).toISOString(), note: data.get("note") }) });
      const result = await response.json() as { error?: string; sharesIssued?: string; rightsBasisTransferred?: string };
      if (!response.ok) throw new Error(result.error ?? "Penebusan belum dapat disimpan.");
      form.reset(); await load(selectedIssue); setMessage(`Tebus HMETD berhasil: ${result.sharesIssued} saham baru; HPP hak Rp${fmt(result.rightsBasisTransferred ?? "0") ?? "0"} dialihkan ke saham.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Penebusan belum dapat disimpan."); }
    finally { setBusy(false); }
  }

  async function calculateEntitlements() {
    if (!selectedIssue) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/rights-issues/${selectedIssue}/entitlements`, { method: "POST" });
      const result = await response.json() as { error?: string; entitlements?: Entitlement[] };
      if (!response.ok) throw new Error(result.error ?? "Entitlement belum dapat dihitung.");
      await load(selectedIssue); setMessage(`Entitlement dihitung untuk ${result.entitlements?.length ?? 0} akun berdasarkan posisi pada tanggal pencatatan.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Entitlement belum dapat dihitung."); }
    finally { setBusy(false); }
  }

  return <section className="rights-section" aria-labelledby="rights-ledger-title">
    <div className="section-heading"><p className="eyebrow">PENCATATAN HMETD</p><h2 id="rights-ledger-title">Aksi dan event right issue</h2><p className="intro">Daftarkan aksi dari prospektus, lalu catat hak diterima, pembelian, penjualan, atau hak yang hangus. Pembelian dan penjualan mengubah saldo kas akun.</p></div>
    {error && <p className="notice error-notice" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}
    <div className="rights-ledger-grid">
      <section className="ledger-panel"><h3>Daftarkan aksi</h3><form className="rights-entry-form" onSubmit={submitIssue}>
        <label>Saham<select name="stockId" required defaultValue=""><option value="" disabled>Pilih saham</option>{stocks.map((stock) => <option key={stock.id} value={stock.id}>{stock.ticker}{stock.issuerName ? ` · ${stock.issuerName}` : ""}</option>)}</select></label>
        <label>Nama aksi<input name="issueName" maxLength={160} placeholder="Contoh: HMETD 2026" required /></label>
        <div className="field-row"><label>Rasio saham lama<input name="oldSharesRatio" type="number" min="0.00000001" step="any" placeholder="Mis. 5" required /></label><label>Rasio saham baru<input name="newSharesRatio" type="number" min="0.00000001" step="any" placeholder="Mis. 2" required /></label></div>
        <label>Harga pelaksanaan per saham (Rp)<input name="subscriptionPrice" type="number" min="0.000001" step="any" required /></label>
        <div className="field-row"><label>Tanggal cum<input name="cumDate" type="date" /></label><label>Tanggal ex<input name="exDate" type="date" /></label></div>
        <div className="field-row"><label>Tanggal pencatatan<input name="recordingDate" type="date" /></label><label>Batas akhir tebus<input name="subscriptionDeadline" type="date" /></label></div>
        <label>Aturan pecahan entitlement<select name="entitlementRounding" defaultValue="official"><option value="official">Ikuti prospektus (wajib bilangan bulat)</option><option value="down">Bulatkan ke bawah</option><option value="nearest">Pembulatan terdekat</option><option value="up">Bulatkan ke atas</option></select></label>
        <label>Sumber / prospektus<input name="sourceLabel" maxLength={255} placeholder="Opsional" /></label><label>URL prospektus<input name="prospectusUrl" type="url" maxLength={2048} placeholder="https://…" /></label>
        <button className="primary-button" disabled={busy || stocks.length === 0}>Simpan aksi</button>
      </form></section>
      <section className="ledger-panel"><h3>Catat event HMETD</h3>{issues.length === 0 ? <p className="empty-state">Daftarkan aksi terlebih dahulu.</p> : <form className="rights-entry-form" onSubmit={submitEvent}>
        <label>Aksi<select value={selectedIssue} onChange={(event) => { setSelectedIssue(event.target.value); void load(event.target.value).catch((cause) => setError(String(cause))); }}>{issues.map((issue) => <option key={issue.id} value={issue.id}>{issue.ticker} · {issue.issueName}</option>)}</select></label>
        <label>Akun sekuritas<select name="accountId" required defaultValue=""> <option value="" disabled>Pilih akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.securityName} · {account.accountLabel}</option>)}</select></label>
        <label>Jenis event<select name="eventType" defaultValue="received">{Object.entries(eventLabels).filter(([value]) => value !== "exercised").map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <div className="field-row"><label>Jumlah hak<input name="quantity" type="number" min="0.00000001" step="any" required /></label><label>Nilai kas (Rp)<input name="cashAmount" type="number" min="0" step="any" defaultValue="0" /></label></div>
        <label>Tanggal dan waktu<input name="occurredAt" type="datetime-local" defaultValue={dateTimeLocal()} required /></label><label>Catatan<input name="note" maxLength={1000} placeholder="Opsional" /></label>
        <p className="field-hint">Isi nilai kas positif: jumlah pembelian untuk “Beli HMETD”, hasil bersih untuk “Jual HMETD”, dan nol untuk event lain. Hak dijual/hangus tidak boleh melebihi saldo.</p>
        <button className="primary-button" disabled={busy || !selectedIssue || accounts.length === 0}>Simpan event</button>
      </form>}</section>
    </div>
    {issues.length > 0 && <section className="ledger-panel rights-exercise-panel"><h3>Tebus HMETD menjadi saham</h3><p className="field-hint">Sistem memakai harga pelaksanaan pada aksi, mengurangi saldo hak, dan mengalihkan HPP hak dengan metode biaya rata-rata ke basis saham baru. Pembayaran tebus masuk ke ledger kas melalui transaksi saham.</p><form className="rights-entry-form rights-exercise-form" onSubmit={submitExercise}>
      <label>Akun sekuritas<select name="accountId" required defaultValue=""><option value="" disabled>Pilih akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.securityName} · {account.accountLabel}</option>)}</select></label>
      <label>Jumlah hak ditebus<input name="quantity" type="number" min="1" step="1" required /></label>
      <label>Tanggal dan waktu<input name="occurredAt" type="datetime-local" defaultValue={dateTimeLocal()} required /></label>
      <label>Catatan<input name="note" maxLength={1000} placeholder="Opsional" /></label>
      <button className="primary-button" disabled={busy || !selectedIssue || accounts.length === 0}>Tebus dan catat saham baru</button>
    </form></section>}
    {selectedIssue && <section className="ledger-panel rights-event-list"><div className="rights-list-heading"><h3>Hak per akun</h3>{entitlements.length === 0 && <button className="secondary-button" disabled={busy || !issues.find((issue) => issue.id === selectedIssue)?.recordingDate || events.length > 0} onClick={() => void calculateEntitlements()}>Hitung dari posisi historis</button>}</div>{entitlements.length === 0 ? <p className="empty-state">Belum dihitung. Perhitungan memakai posisi saham pada akhir tanggal pencatatan dan rasio aksi.</p> : <div className="table-scroll"><table><thead><tr><th>Akun</th><th>Saham eligible</th><th>Entitlement exact</th><th>Hak bulat</th><th>Pecahan hak</th><th>Posisi per tanggal</th></tr></thead><tbody>{entitlements.map((item) => <tr key={item.accountId}><td>{item.securityName} · {item.accountLabel}</td><td>{fmt(String(item.eligibleShares))}</td><td>{fmt(item.entitlementExact)}</td><td>{fmt(String(item.entitlementShares))}</td><td>{fmt(item.fractionalEntitlement)}</td><td>{new Date(item.entitlementAsOf).toLocaleString("id-ID")}</td></tr>)}</tbody></table></div>}</section>}
    <section className="ledger-panel rights-event-list"><h3>Riwayat event</h3>{events.length === 0 ? <p className="empty-state">Belum ada event pada aksi ini.</p> : <div className="table-scroll"><table><thead><tr><th>Tanggal</th><th>Akun</th><th>Event</th><th>Jumlah hak</th><th>Arus kas</th><th>HPP hak dipakai</th><th>Realisasi hak</th><th>Catatan</th></tr></thead><tbody>{events.map((item) => <tr key={item.publicId}><td>{new Date(item.occurredAt).toLocaleString("id-ID")}</td><td>{item.securityName} · {item.accountLabel}</td><td>{eventLabels[item.eventType] ?? item.eventType}</td><td>{fmt(item.rightQuantity)}</td><td>{fmt(item.cashDelta)}</td><td>{fmt(item.basisCostUsed)}</td><td className={Number(item.realizedPl) >= 0 ? "gain" : "loss"}>{fmt(item.realizedPl)}</td><td>{item.note || "—"}</td></tr>)}</tbody></table></div>}</section>
  </section>;
}
