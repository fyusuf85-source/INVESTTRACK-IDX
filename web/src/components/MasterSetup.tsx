"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { TradeLedger } from "@/components/TradeLedger";
import { CashAndPrices } from "@/components/CashAndPrices";
import { ReconciliationPanel } from "@/components/ReconciliationPanel";
import { RightsPlanner } from "@/components/RightsPlanner";
import { RightsLedger } from "@/components/RightsLedger";
import { DividendLedger } from "@/components/DividendLedger";
import { ResearchDesk } from "@/components/ResearchDesk";
import { Dashboard } from "@/components/Dashboard";
import { TransferLedger } from "@/components/TransferLedger";
import { CorporateActions } from "@/components/CorporateActions";
import { ReportsCenter } from "@/components/ReportsCenter";
import { ReviewJournal } from "@/components/ReviewJournal";
import { AccountSecurity } from "@/components/AccountSecurity";
import { CalendarView } from "@/components/CalendarView";
import { SupervisorPanel } from "@/components/SupervisorPanel";

type Security = { id: string; name: string; brokerName: string | null };
type Account = { id: string; securityId: string; securityName: string; accountLabel: string; accountCode: string | null; lotSize: number; buyFeeRate: string; sellFeeRate: string; sellTaxRate: string; otherFeeRate: string; feeRoundingMode: string };
type Sector = { id: string; name: string };
type Stock = { id: string; ticker: string; issuerName: string | null; sectorId: string | null; sectorName: string | null };

export function MasterSetup({ displayName, email, onLogout }: { displayName: string; email: string; onLogout: () => void }) {
  const [securities, setSecurities] = useState<Security[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [activeModule, setActiveModule] = useState("dashboard");
  const [activeMaster, setActiveMaster] = useState<"securities" | "accounts" | "sectors" | "stocks">("securities");
  const modules = [
    { id: "dashboard", label: "Ringkasan", icon: "⌂", group: "OVERVIEW" },
    { id: "transactions", label: "Transaksi saham", icon: "↕", group: "AKTIVITAS" },
    { id: "cash", label: "Kas & harga", icon: "◉", group: "MARKET" },
    { id: "dividends", label: "Dividen", icon: "↓", group: "AKTIVITAS" },
    { id: "transfers", label: "Transfer saham", icon: "⇄", group: "AKTIVITAS" },
    { id: "research", label: "Watchlist & rencana", icon: "◎", group: "MARKET" },
    { id: "rights", label: "Right issue", icon: "◇", group: "AKSI INVESTASI" },
    { id: "actions", label: "Aksi korporasi", icon: "✳", group: "AKSI INVESTASI" },
    { id: "calendar", label: "Kalender", icon: "📅", group: "AKSI INVESTASI" },
    { id: "reports", label: "Laporan", icon: "▤", group: "INSIGHT" },
    { id: "reviews", label: "Jurnal evaluasi", icon: "✎", group: "INSIGHT" },
    { id: "reconcile", label: "Rekonsiliasi", icon: "✓", group: "INSIGHT" },
    { id: "account", label: "Akun & keamanan", icon: "⚿", group: "SYSTEM" },
    { id: "setup", label: "Data master", icon: "⚙", group: "SYSTEM" },
    { id: "supervisor", label: "Status sistem", icon: "⚙", group: "SYSTEM" },
  ];
  const currentModule = modules.find((module) => module.id === activeModule) ?? modules[0];
  const headerDate = new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date()).toUpperCase();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const responses = await Promise.all([
        fetch("/api/securities", { cache: "no-store" }),
        fetch("/api/accounts", { cache: "no-store" }),
        fetch("/api/sectors", { cache: "no-store" }),
        fetch("/api/stocks", { cache: "no-store" }),
      ]);
      if (responses.some((response) => !response.ok)) throw new Error("Data dasar belum dapat dimuat.");
      const [s, a, c, st] = await Promise.all(responses.map((response) => response.json()));
      setSecurities(s.securities);
      setAccounts(a.accounts);
      setSectors(c.sectors);
      setStocks(st.stocks);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data dasar belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function submit(event: FormEvent<HTMLFormElement>, endpoint: string, payload: Record<string, unknown>, successMessage: string) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Data tidak dapat disimpan.");
      form.reset();
      setMessage(successMessage);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data tidak dapat disimpan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="workspace-shell">
      <aside className="app-sidebar">
        <div className="sidebar-brand"><span className="brand-symbol">I</span><div><strong>InvestTrack</strong><small>IDX PORTFOLIO</small></div></div>
        <div className="sidebar-user"><span className="avatar-mark">{displayName.slice(0, 1).toUpperCase()}</span><div><strong>{displayName}</strong><small>Investor pribadi</small></div></div>
        <nav className="module-navigation" aria-label="Navigasi aplikasi">
          {[...new Set(modules.map((module) => module.group))].map((group) => <div className="nav-group" key={group}><p>{group}</p>{modules.filter((module) => module.group === group).map((module) => <button key={module.id} className={activeModule === module.id ? "nav-item active" : "nav-item"} onClick={() => setActiveModule(module.id)} aria-current={activeModule === module.id ? "page" : undefined}><span className="nav-icon">{module.icon}</span>{module.label}</button>)}</div>)}
        </nav>
        <div className="sidebar-status"><span className="status-dot"/><span>Database tersambung</span></div>
        <button className="sidebar-logout" onClick={onLogout}>↪ <span>Keluar</span></button>
      </aside>

      <div className="workspace-main">
      <header className="workspace-header">
        <div><p className="eyebrow">INVESTTRACK IDX <span className="header-divider">/</span> {currentModule.group}</p><h1>{currentModule.label}</h1><p className="intro">{activeModule === "dashboard" ? `Selamat datang kembali, ${displayName}. Pantau portofolio Anda dalam satu tampilan.` : `Kelola ${currentModule.label.toLowerCase()} portofolio Anda.`}</p></div>
        <div className="header-actions"><span className="header-date">{headerDate}</span><button className="secondary-button logout-button" onClick={onLogout}>Keluar</button></div>
      </header>

      {(message || error) && <p className={error ? "notice error-notice" : "notice"} role={error ? "alert" : "status"}>{error || message}</p>}
      {activeModule === "dashboard" && <Dashboard onNavigate={setActiveModule} />}
      {loading && activeModule === "setup" && <p className="muted">Memuat data…</p>}

      {activeModule === "setup" && <>
        <div className="master-overview" aria-label="Kategori data master">
          <button className={activeMaster === "securities" ? "master-overview-item active" : "master-overview-item"} onClick={() => setActiveMaster("securities")}><span>Sekuritas</span><strong>{securities.length}</strong><small>Broker terdaftar</small></button>
          <button className={activeMaster === "accounts" ? "master-overview-item active" : "master-overview-item"} onClick={() => setActiveMaster("accounts")}><span>Akun sekuritas</span><strong>{accounts.length}</strong><small>Konfigurasi akun</small></button>
          <button className={activeMaster === "sectors" ? "master-overview-item active" : "master-overview-item"} onClick={() => setActiveMaster("sectors")}><span>Sektor</span><strong>{sectors.length}</strong><small>Kategori emiten</small></button>
          <button className={activeMaster === "stocks" ? "master-overview-item active" : "master-overview-item"} onClick={() => setActiveMaster("stocks")}><span>Saham</span><strong>{stocks.length}</strong><small>Instrumen terdaftar</small></button>
        </div>
        <div className="master-workspace">
          <div className="master-workspace-heading"><div><p className="eyebrow">PENGELOLAAN DATA</p><h2>{activeMaster === "securities" ? "Sekuritas" : activeMaster === "accounts" ? "Akun sekuritas" : activeMaster === "sectors" ? "Sektor saham" : "Daftar saham"}</h2><p>Kelola referensi yang digunakan di seluruh pencatatan transaksi.</p></div><span className="master-record-total">{activeMaster === "securities" ? securities.length : activeMaster === "accounts" ? accounts.length : activeMaster === "sectors" ? sectors.length : stocks.length} data</span></div>
          <div className="master-layout">
            <section className="master-editor">
              <div className="master-editor-heading"><span className="master-editor-plus">＋</span><div><h3>Tambah data</h3><p>Lengkapi informasi di bawah ini.</p></div></div>
              {activeMaster === "securities" && <form onSubmit={(event) => { const data = new FormData(event.currentTarget); void submit(event, "/api/securities", { name: data.get("name"), brokerName: data.get("brokerName") }, "Sekuritas ditambahkan."); }}>
                <label>Nama sekuritas<input name="name" maxLength={160} placeholder="Contoh: Sekuritas Nusantara" required /></label>
                <label>Nama broker <span className="optional-label">Opsional</span><input name="brokerName" maxLength={160} placeholder="Nama perusahaan broker" /></label>
                <button className="primary-button" disabled={busy}>Tambah sekuritas <span>＋</span></button>
              </form>}
              {activeMaster === "accounts" && <form onSubmit={(event) => { const data = new FormData(event.currentTarget); void submit(event, "/api/accounts", { securityId: data.get("securityId"), accountLabel: data.get("accountLabel"), accountCode: data.get("accountCode"), currency: data.get("currency"), lotSize: data.get("lotSize"), buyFeeRate: data.get("buyFeeRate"), sellFeeRate: data.get("sellFeeRate"), sellTaxRate: data.get("sellTaxRate"), otherFeeRate: data.get("otherFeeRate"), feeRoundingMode: data.get("feeRoundingMode") }, "Akun sekuritas ditambahkan."); }}>
                <label>Sekuritas<select name="securityId" required defaultValue=""><option value="" disabled>Pilih sekuritas</option>{securities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Nama akun<input name="accountLabel" maxLength={160} placeholder="Contoh: Akun utama" required /></label>
                <label>Kode akun <span className="optional-label">Opsional</span><input name="accountCode" maxLength={120} placeholder="Kode internal akun" /></label>
                <div className="field-row"><label>Mata uang<input name="currency" defaultValue="IDR" maxLength={3} required /></label><label>Ukuran lot<input name="lotSize" type="number" min="1" max="1000000" defaultValue="100" required /></label></div>
                <div className="fee-settings"><p>Struktur biaya <span>Persentase dari nilai transaksi</span></p><div className="field-row"><label>Fee beli (%)<input name="buyFeeRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" required /></label><label>Fee jual (%)<input name="sellFeeRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" required /></label></div><div className="field-row"><label>Pajak jual (%)<input name="sellTaxRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" required /></label><label>Biaya lain (%)<input name="otherFeeRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" required /></label></div></div>
                <label>Pembulatan biaya<select name="feeRoundingMode" defaultValue="half_up"><option value="half_up">Ke rupiah terdekat</option><option value="up">Pembulatan ke atas</option><option value="down">Pembulatan ke bawah</option></select></label>
                <p className="field-hint">Contoh: masukkan 0,15 untuk tarif 0,15%.</p><button className="primary-button" disabled={busy || securities.length === 0}>Tambah akun <span>＋</span></button>
              </form>}
              {activeMaster === "sectors" && <form onSubmit={(event) => { const data = new FormData(event.currentTarget); void submit(event, "/api/sectors", { name: data.get("name") }, "Sektor ditambahkan."); }}>
                <label>Nama sektor<input name="name" maxLength={120} placeholder="Contoh: Keuangan" required /></label><button className="primary-button" disabled={busy}>Tambah sektor <span>＋</span></button>
              </form>}
              {activeMaster === "stocks" && <form onSubmit={(event) => { const data = new FormData(event.currentTarget); void submit(event, "/api/stocks", { ticker: data.get("ticker"), issuerName: data.get("issuerName"), sectorId: data.get("sectorId") }, "Saham ditambahkan."); }}>
                <label>Kode saham<input name="ticker" maxLength={12} placeholder="Contoh: BBCA" required /></label><label>Nama emiten <span className="optional-label">Opsional</span><input name="issuerName" maxLength={200} placeholder="Nama perusahaan" /></label><label>Sektor<select name="sectorId" defaultValue=""><option value="">Pilih sektor</option>{sectors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button className="primary-button" disabled={busy}>Tambah saham <span>＋</span></button>
              </form>}
            </section>

            <section className="master-directory">
              <div className="master-directory-heading"><div><h3>{activeMaster === "securities" ? "Sekuritas terdaftar" : activeMaster === "accounts" ? "Akun terdaftar" : activeMaster === "sectors" ? "Sektor terdaftar" : "Saham terdaftar"}</h3><p>Data ini tersedia untuk transaksi dan laporan.</p></div><span>{activeMaster === "securities" ? securities.length : activeMaster === "accounts" ? accounts.length : activeMaster === "sectors" ? sectors.length : stocks.length} entri</span></div>
              <div className="master-table-wrap">
                {activeMaster === "securities" && <table className="master-table"><thead><tr><th>Nama sekuritas</th><th>Broker</th><th>Status</th></tr></thead><tbody>{securities.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.brokerName || "—"}</td><td><span className="master-status">Aktif</span></td></tr>)}</tbody></table>}
                {activeMaster === "accounts" && <table className="master-table"><thead><tr><th>Sekuritas / akun</th><th>Ukuran lot</th><th>Fee beli</th><th>Fee jual + pajak</th></tr></thead><tbody>{accounts.map((item) => <tr key={item.id}><td><strong>{item.securityName}</strong><small>{item.accountLabel}</small></td><td>{item.lotSize} lembar</td><td>{item.buyFeeRate}%</td><td>{item.sellFeeRate}% + {item.sellTaxRate}%</td></tr>)}</tbody></table>}
                {activeMaster === "sectors" && <table className="master-table"><thead><tr><th>Nama sektor</th><th>Status</th></tr></thead><tbody>{sectors.map((item) => <tr key={item.id}><td><strong>{item.name}</strong></td><td><span className="master-status">Aktif</span></td></tr>)}</tbody></table>}
                {activeMaster === "stocks" && <table className="master-table"><thead><tr><th>Kode</th><th>Nama emiten</th><th>Sektor</th><th>Status</th></tr></thead><tbody>{stocks.map((item) => <tr key={item.id}><td><span className="ticker-chip">{item.ticker}</span></td><td>{item.issuerName || "—"}</td><td>{item.sectorName || "Belum dikategorikan"}</td><td><span className="master-status">Dipantau</span></td></tr>)}</tbody></table>}
                {(activeMaster === "securities" && securities.length === 0 || activeMaster === "accounts" && accounts.length === 0 || activeMaster === "sectors" && sectors.length === 0 || activeMaster === "stocks" && stocks.length === 0) && <div className="master-empty"><span>▤</span><strong>Belum ada data</strong><p>Tambahkan data pertama melalui formulir di sebelah kiri.</p></div>}
              </div>
            </section>
          </div>
        </div>
      </>}
      {activeModule === "transactions" && <TradeLedger />}
      {activeModule === "cash" && <CashAndPrices />}
      {activeModule === "reconcile" && <ReconciliationPanel />}
      {activeModule === "rights" && <><RightsLedger /><RightsPlanner /></>}
      {activeModule === "dividends" && <DividendLedger />}
      {activeModule === "research" && <ResearchDesk />}
      {activeModule === "transfers" && <TransferLedger />}
      {activeModule === "actions" && <CorporateActions />}
      {activeModule === "reports" && <ReportsCenter />}
      {activeModule === "reviews" && <ReviewJournal />}
      {activeModule === "calendar" && <CalendarView />}
      {activeModule === "supervisor" && <SupervisorPanel />}
      {activeModule === "account" && <AccountSecurity displayName={displayName} email={email} />}
      <p className="workspace-footnote app-footnote">InvestTrack IDX <span>•</span> Harga pasar dari penyedia data dan input manual</p>
      </div>
    </main>
  );
}
