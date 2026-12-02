"use client";

import Decimal from "decimal.js";
import { FormEvent, useCallback, useEffect, useState } from "react";

type Account = { id: string; accountLabel: string; securityName: string };
type Stock = { id: string; ticker: string };
type CashBalance = { accountId: string; accountLabel: string; securityName: string; systemCash: string; netExternalCapital: string };
type CashEvent = { publicId: string; accountLabel: string; securityName: string; eventType: string; occurredAt: string; amount: string; cashDelta: string; note: string | null };
type PricePoint = { stockId: string; ticker: string; price: string; sourceType: string; sourceLabel: string | null; status: "fresh" | "stale"; observedAt: string };

function rupiah(value: string): string {
  const rounded = new Decimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0);
  return `Rp${new Intl.NumberFormat("id-ID").format(BigInt(rounded))}`;
}

function localDateTimeValue(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function CashAndPrices() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [balances, setBalances] = useState<CashBalance[]>([]);
  const [events, setEvents] = useState<CashEvent[]>([]);
  const [prices, setPrices] = useState<PricePoint[]>([]);
  const [cashType, setCashType] = useState("deposit");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const responses = await Promise.all([
        fetch("/api/accounts", { cache: "no-store" }),
        fetch("/api/stocks", { cache: "no-store" }),
        fetch("/api/cash-flows", { cache: "no-store" }),
        fetch("/api/prices", { cache: "no-store" }),
      ]);
      if (responses.some((response) => !response.ok)) throw new Error("Data kas atau harga belum dapat dimuat.");
      const [a, s, c, p] = await Promise.all(responses.map((response) => response.json()));
      setAccounts(a.accounts);
      setStocks(s.stocks);
      setBalances(c.balances);
      setEvents(c.events);
      setPrices(p.prices);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data kas atau harga belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function submitCash(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(""); setMessage("");
    try {
      const response = await fetch("/api/cash-flows", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          accountId: data.get("accountId"), eventType: cashType,
          occurredAt: new Date(String(data.get("occurredAt"))).toISOString(), amount: data.get("amount"), note: data.get("note"),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Arus kas belum dapat disimpan.");
      form.reset();
      setMessage("Arus kas tersimpan. Saldo sistem sudah diperbarui.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Arus kas belum dapat disimpan.");
    } finally { setBusy(false); }
  }

  async function submitPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(""); setMessage("");
    try {
      const response = await fetch("/api/prices", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockId: data.get("stockId"), price: data.get("price"), sourceLabel: data.get("sourceLabel"),
          status: data.get("status"), observedAt: new Date(String(data.get("observedAt"))).toISOString(),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Harga belum dapat disimpan.");
      form.reset();
      setMessage("Harga manual tersimpan bersama sumber dan waktunya.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Harga belum dapat disimpan.");
    } finally { setBusy(false); }
  }

  return (
    <section className="cash-price-section" aria-labelledby="cash-price-heading">
      <div className="section-heading"><p className="eyebrow">KAS & HARGA</p><h2 id="cash-price-heading">Saldo akun dan harga saham</h2><p className="intro">Setoran tetap modal eksternal; harga manual selalu ditandai dengan sumber dan waktu.</p></div>
      {(message || error) && <p className={error ? "notice error-notice" : "notice"} role={error ? "alert" : "status"}>{error || message}</p>}
      <div className="master-grid cash-price-grid">
        <section className="master-card"><h2>Catat arus kas</h2>
          {accounts.length === 0 ? <p className="empty-state">Tambahkan akun sekuritas terlebih dahulu.</p> : <form onSubmit={submitCash}>
            <label>Akun<select name="accountId" defaultValue="" required><option value="" disabled>Pilih akun</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.securityName} · {account.accountLabel}</option>)}</select></label>
            <label>Jenis<select value={cashType} onChange={(event) => setCashType(event.target.value)}><option value="starting_cash">Saldo awal</option><option value="deposit">Setoran / top up</option><option value="withdrawal">Penarikan</option><option value="admin_fee">Biaya administrasi</option><option value="interest">Bunga RDN</option><option value="other_income">Pemasukan lain</option><option value="correction">Koreksi kas (+/-)</option></select></label>
            <label>{cashType === "correction" ? "Perubahan kas (Rp, boleh negatif)" : "Jumlah (Rp, positif)"}<input name="amount" type="number" step="0.01" min={cashType === "correction" ? undefined : "0.01"} placeholder="Masukkan jumlah" required /></label>
            <label>Tanggal dan waktu<input name="occurredAt" type="datetime-local" defaultValue={localDateTimeValue()} required /></label>
            <label>Catatan<input name="note" maxLength={1000} placeholder="Opsional" /></label>
            <button className="primary-button" disabled={busy}>Simpan arus kas</button>
          </form>}
          <ul className="item-list">{balances.map((balance) => <li key={balance.accountId}><strong>{balance.securityName} · {balance.accountLabel}</strong><span>Kas sistem {rupiah(balance.systemCash)} · Modal bersih {rupiah(balance.netExternalCapital)}</span></li>)}</ul>
        </section>

        <section className="master-card"><h2>Catat harga manual</h2>
          {stocks.length === 0 ? <p className="empty-state">Tambahkan saham terlebih dahulu.</p> : <form onSubmit={submitPrice}>
            <label>Kode saham<select name="stockId" defaultValue="" required><option value="" disabled>Pilih saham</option>{stocks.map((stock) => <option key={stock.id} value={stock.id}>{stock.ticker}</option>)}</select></label>
            <label>Harga per lembar (Rp)<input name="price" type="number" min="0.000001" step="0.000001" placeholder="Contoh: 1250" required /></label>
            <label>Sumber harga<input name="sourceLabel" maxLength={120} placeholder="Contoh: aplikasi sekuritas" required /></label>
            <label>Status data<select name="status" defaultValue="fresh"><option value="fresh">Terbaru menurut input</option><option value="stale">Tertunda / lama</option></select></label>
            <label>Waktu harga berlaku<input name="observedAt" type="datetime-local" defaultValue={localDateTimeValue()} required /></label>
            <button className="primary-button" disabled={busy}>Simpan harga</button>
          </form>}
          <ul className="item-list">{prices.map((price) => <li key={price.stockId}><strong>{price.ticker} · {rupiah(price.price)}</strong><span>{price.sourceType === "manual" ? "Manual" : "Penyedia data"} · {price.sourceLabel || "Sumber tidak disebutkan"} · {price.status === "stale" ? "Tertunda" : "Terbaru saat dicatat"} · {new Date(price.observedAt).toLocaleString("id-ID")}</span></li>)}</ul>
        </section>
      </div>

      <div className="ledger-panel cash-event-panel"><h3>Riwayat arus kas</h3>{loading ? <p className="muted">Memuat…</p> : events.length === 0 ? <p className="empty-state">Belum ada arus kas.</p> : <div className="table-scroll"><table><thead><tr><th>Tanggal</th><th>Akun</th><th>Jenis</th><th>Kas</th><th>Modal eksternal</th><th>Catatan</th></tr></thead><tbody>{events.map((item) => <tr key={item.publicId}><td>{new Date(item.occurredAt).toLocaleString("id-ID")}</td><td>{item.securityName} · {item.accountLabel}</td><td>{item.eventType}</td><td>{rupiah(item.cashDelta)}</td><td>{item.cashDelta === item.amount && ["starting_cash", "deposit"].includes(item.eventType) ? rupiah(item.amount) : item.eventType === "withdrawal" ? `-${rupiah(item.amount)}` : "—"}</td><td>{item.note || "—"}</td></tr>)}</tbody></table></div>}</div>
    </section>
  );
}
