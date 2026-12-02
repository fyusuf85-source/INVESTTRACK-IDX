# InvestTrack IDX — SRS, Arsitektur, dan Aturan Bisnis

Status: aplikasi lokal berjalan pada 19 November 2026; MySQL tersambung, TypeScript check dan production build lulus. Spesifikasi ini mencatat implementasi dan batas yang masih ada.

## 1. Tujuan dan batas

InvestTrack IDX adalah aplikasi web pribadi untuk mencatat investasi saham BEI lintas sekuritas. Nilai finansial bersumber dari ledger transaksi dan event aksi korporasi; dashboard dan laporan adalah hasil turunan ledger. Aplikasi tidak memberikan keputusan investasi otomatis dan tidak menganggap harga tertunda sebagai harga terkini.

Fondasi, ledger transaksi, kas, harga manual, rekonsiliasi, HMETD, dividen, aksi korporasi, transfer saham, riset/rencana, review, dashboard/snapshot, laporan CSV, dan Modified Dietz telah tersedia. Database lokal sudah diinisialisasi dan workbook sumber telah diimpor. Harga eksternal, indeks IHSG, ekspor XLSX/PDF, antarmuka impor generik, kalender notifikasi, estimasi pajak, serta prosedur backup/restore otomatis belum tersedia.

## 2. Workbook yang diverifikasi

Workbook memiliki 24 sheet: Menu, Transaksi, Transaksi RI, Dividen, Arus Dana, Transfer Saham, Aksi Korporasi, Dashboard, Portofolio, Watchlist, Posisi Dana, Riwayat, Laporan, Evaluasi, Benchmark, Proyeksi Dividen, Rekap Pajak, Rencana Trading, Ukuran Posisi, Simulasi, Right Issue, Cek Data, Pengaturan, dan Panduan.

Data input lengkap yang teramati: 265 transaksi (208 Stockbit, 57 KB Valbury; 161 beli, 104 jual), 4 event HMETD ENRG di KB Valbury, 4 dividen, 34 arus dana, 1 stock split ENRG. Belum ada transfer saham dengan input lengkap. Watchlist, trading plan, Right Issue, dan kalender memiliki contoh eksplisit yang harus dikecualikan dari impor otomatis. Pemetaan workbook adalah titik awal, bukan kontrak migrasi.

### Temuan migrasi berisiko

1. Rumus HPP dan validasi jual di `Transaksi` menggunakan kode saham tanpa sekuritas pada beberapa agregasi. Implementasi baru wajib mengisolasi posisi dengan kunci `(akun sekuritas, saham)`.
2. Formula lembar kerja mengikuti urutan baris. Mesin baru harus memakai urutan waktu event yang stabil; transaksi pada waktu sama memerlukan sequence eksplisit.
3. Right Issue dan watchlist berisi data hipotetis. Data yang ditandai `CONTOH` tidak menjadi transaksi aktual.
4. Harga otomatis bergantung pada GOOGLEFINANCE; riwayat mencatat snapshot oleh skrip. Import harga perlu menyimpan vendor, timestamp, dan status.
5. Rentang formula workbook dibatasi, termasuk Transaksi 1.001 baris dan Transaksi RI 301 baris. Aplikasi tidak menetapkan batas semacam itu.
6. Benchmark workbook adalah simulasi arus dana pada IHSG dengan batas catatan; bukan pengganti TWR atau Modified Dietz yang disepakati.

## 3. Persyaratan fungsional

- Pengguna dapat mengelola banyak sekuritas dan akun, saham, sektor, konfigurasi lot, fee, zona waktu, serta preferensi risiko.
- Seluruh transaksi punya akun sekuritas, saham, timestamp, urutan event, jumlah, harga, dan snapshot fee/pajak yang benar-benar dipakai.
- Sistem membentuk posisi, basis biaya, kas, realized/unrealized P/L dari event yang tercatat. Edit historis membuat audit trail dan menghitung ulang event berikutnya.
- Sistem mendukung rights issue dari penerimaan, pembelian/penjualan HMETD, exercise, koreksi, expiry, sampai saham hasil exercise.
- Sistem mencatat dividen, corporate action, transfer saham, arus dana, harga pasar, rencana trading, watchlist, rekonsiliasi, dan snapshot portofolio.
- Laporan menyediakan filter periode dan akun; ekspor CSV/XLSX/PDF ditambahkan pada tahap laporan.
- Impor workbook menampilkan preview, deteksi duplikat/kode tak dikenal/field wajib kosong, penanda contoh, laporan validasi, dan rekonsiliasi sebelum commit.
- Data sensitif akun dilindungi, akses dibatasi ke pemilik, dan perubahan finansial tidak dihapus permanen melalui UI biasa.

## 4. Persyaratan non-fungsional

- Web responsif; autentikasi, otorisasi server-side, validasi input server-side, CSRF/session controls, dan pengamanan rahasia koneksi.
- Untuk instalasi pribadi, satu pemilik dibuat melalui bootstrap ber-token satu kali; sesi server memakai token acak yang hanya disimpan sebagai SHA-256 digest, cookie HttpOnly/SameSite=Strict, dan lockout setelah lima login gagal dalam 15 menit.
- Database relasional MySQL 8.4 LTS/InnoDB dengan foreign key, enforced check constraint, indeks, transaksi ACID untuk posting ledger, timestamp UTC, dan soft-delete hanya untuk data non-ledger.
- Nilai keuangan disimpan dalam tipe decimal/numeric; jangan gunakan floating point biner untuk posting keuangan.
- Ledger finansial append-only secara prinsip. Koreksi menggunakan reversal/correction event dan audit log.
- Backup dan restore terdokumentasi; deployment harus menjalankan migrasi secara terkendali.
- Setiap angka hasil dapat ditelusuri ke event dan komponen hitungnya.

## 5. Arsitektur

```mermaid
flowchart LR
  U[Browser: desktop / tablet / Android] --> W[Next.js App Router + TypeScript]
  W --> A[Auth & access control]
  W --> V[Server validation / application services]
  V --> C[Central calculation engine]
  C --> L[MySQL InnoDB event ledger]
  V --> R[Reports / exports / snapshots]
  P[Price provider or manual price] --> I[Price ingestion and freshness checks]
  I --> L
  X[Excel/CSV importer] --> Q[Preview, mapping, validation] --> L
  L --> B[Backup and restore process]
```

**Stack:** Next.js App Router + TypeScript, MySQL 8.4 LTS/InnoDB, and the `mysql2` promise driver. Keep financial logic in server-side application/domain services, not UI formulas. Start with SQL migrations and a repository/service boundary; ORM choice remains an implementation detail and must not weaken constraints or decimal fidelity. No market-data vendor is assumed until one is selected.

## 6. Domain model and ERD

```mermaid
erDiagram
  USERS ||--o{ SECURITY_ACCOUNTS : owns
  SECURITIES ||--o{ SECURITY_ACCOUNTS : provides
  USERS ||--o{ STOCKS : owns_master
  SECTORS ||--o{ STOCKS : classifies
  SECURITY_ACCOUNTS ||--o{ LEDGER_EVENTS : records
  STOCKS ||--o{ LEDGER_EVENTS : concerns
  LEDGER_EVENTS ||--o{ LEDGER_FEES : charges
  LEDGER_EVENTS ||--o{ AUDIT_LOGS : audited
  USERS ||--o{ RIGHTS_ISSUES : registers
  RIGHTS_ISSUES ||--o{ RIGHTS_EVENTS : includes
  LEDGER_EVENTS ||--o{ RIGHTS_ALLOCATIONS : links
  RIGHTS_ISSUES ||--o{ RIGHTS_ALLOCATIONS : allocates
  USERS ||--o{ CORPORATE_ACTIONS : records
  CORPORATE_ACTIONS ||--o{ CORPORATE_ACTION_EVENTS : applies
  USERS ||--o{ CASH_EVENTS : records
  SECURITY_ACCOUNTS ||--o{ CASH_EVENTS : affects
  USERS ||--o{ STOCK_TRANSFERS : records
  STOCKS ||--o{ STOCK_TRANSFERS : moves
  SECURITY_ACCOUNTS ||--o{ STOCK_TRANSFERS : source_or_target
  USERS ||--o{ DIVIDENDS : records
  STOCKS ||--o{ DIVIDENDS : pays
  SECURITY_ACCOUNTS ||--o{ DIVIDENDS : receives
  USERS ||--o{ PRICE_POINTS : observes
  STOCKS ||--o{ PRICE_POINTS : priced
  USERS ||--o{ PORTFOLIO_SNAPSHOTS : snapshots
  USERS ||--o{ WATCHLIST_ITEMS : watches
  STOCKS ||--o{ WATCHLIST_ITEMS : listed
  USERS ||--o{ TRADING_PLANS : plans
  STOCKS ||--o{ TRADING_PLANS : planned
  TRADING_PLANS ||--o{ TRADING_REVIEWS : reviewed
  USERS ||--o{ RECONCILIATIONS : reconciles
  USERS ||--o{ IMPORT_JOBS : imports
  IMPORT_JOBS ||--o{ IMPORT_ROWS : previews
```

### Entitas dan kunci

| Entitas | Isi dan relasi pokok |
|---|---|
| users | Identitas pemilik, email unik, hash password/session metadata |
| app_instance | Baris singleton yang menautkan satu instalasi pribadi ke pemilik; row lock mencegah dua bootstrap bersamaan |
| auth_sessions, auth_login_limits | Digest sesi dan expiry/revocation; pembatasan percobaan login per email |
| securities, security_accounts | Broker dan akun milik user; identitas RDN terenkripsi atau hanya label aman |
| sectors, stocks | Master saham per user, kode unik per user, sektor, status listing |
| ledger_events, ledger_fees | Event beli/jual/koreksi; jumlah bertanda, harga, lot snapshot, fee snapshot, sumber dan timestamp |
| stock_trades | Event beli/jual dengan fee/rate snapshot, cash delta, HPP jual, realized P/L, status batal, dan idempotency key |
| stock_positions | Posisi turunan terakhir per `(user_id, account_id, stock_id)`; dapat dibangun ulang dari trade ledger |
| cash_events | Setoran, penarikan, bunga, biaya, koreksi dan referensi ledger; arus eksternal terpisah dari pendapatan |
| rights_issues, rights_events, rights_allocations | Syarat/kalender aksi, penerimaan dan perubahan hak, asal dana hak, alokasi ke jual/tebus/hangus |
| corporate_actions | Split, reverse, bonus, perubahan kode, merger, dividen saham dan event terkait |
| stock_transfers | Akun asal/tujuan dan jumlah; memindahkan basis biaya tanpa P/L konsolidasi |
| dividends | Tanggal, jumlah berhak, bruto, pajak/biaya/neto, status pembayaran, kas posting tepat satu kali |
| price_points | Harga, vendor/manual, observed_at, status/freshness |
| portfolio_snapshots | Nilai turunan berjangka untuk grafik; dapat dibangun ulang dari ledger dan harga |
| watchlist_items, trading_plans, trading_reviews | Target, tesis, stop, risk/reward, status, evaluasi psikologi dan hasil |
| reconciliations | Kas/saham sistem dan aktual, selisih, referensi dokumen dan status penyelesaian |
| audit_logs | Append-only actor, entity, action, before/after, reason, timestamp |
| app_settings, notifications | Konfigurasi per user dan pengingat tanggal/event |
| import_jobs, import_rows | Sumber file, hash, mapping, preview, status validasi, error, duplikat, outcome |

## 7. Aturan database dan konsistensi

- Semua tabel kepemilikan user membawa `user_id`; foreign key komposit mencegah referensi lintas user.
- MySQL baseline: MySQL 8.4 LTS, InnoDB, `utf8mb4`; `CHECK` constraints are enforced (MySQL 8.0.16+). IDs use canonical UUID strings for portability. UTC `DATETIME(6)` values are written/read in UTC by the application.
- MySQL DDL statements auto-commit; schema changes must be applied as ordered, versioned migrations and recovery is by a forward migration/backup restore, not a presumed transactional rollback.
- Posisi saham dihitung per `(user_id, security_account_id, stock_id)`. Posisi gabungan adalah agregasi per user dan stock.
- Satuan integer lembar menjadi kuantitas ledger saham; rasio aksi korporasi/hak dapat pecahan decimal sampai aturan pembulatan aksi diketahui.
- Rupiah dan harga memakai `NUMERIC`; mata uang dicatat eksplisit (default IDR). Tidak membulatkan nilai antara, pembulatan dilakukan sesuai kebijakan per settlement.
- Ledger asli tidak dihapus; koreksi menambah reversal/event baru. Rebuild posisi dilakukan atomik.
- Perubahan tarif fee berlaku untuk transaksi mendatang; transaksi lama menyimpan nilai tarif dan jumlah fee aktual.
- Constraint menolak kuantitas/harga negatif tidak sah, jual melebihi posisi, hak dipakai melebihi hak tersedia, serta idempotency key ganda.
- Harga pasar selalu memiliki status (fresh/stale/manual/unavailable) dan waktu observasi.

## 8. Formula sumber kebenaran

Definisi memakai jumlah saham dalam lembar, fee sebagai nilai positif, dan rata-rata biaya per lembar. Semua dihitung per akun saham.

1. **Nilai bruto:** `q × p`, dengan `q = lot × lot_size_snapshot`.
2. **Biaya beli:** `gross + buy_fees`; kas berubah `-(gross + buy_fees)`.
3. **Hasil jual neto:** `gross - sell_fees`; kas berubah `+(gross - sell_fees)`.
4. **Average cost:** `opening_cost + buy_cost + corporate_cost_additions` dibagi `opening_shares + bought_shares + corporate_share_additions`; basis dan lembar turun sebanding pada penjualan. Transfer keluar/masuk memindahkan basis dan lembar yang sama.
5. **HPP jual:** `shares_sold × average_cost_per_share_before_sale`.
6. **Realized P/L:** `net_sale_proceeds - HPP_sold`. Pajak penjualan final yang termasuk fee jual mengurangi proceeds; laporan pajak tetap memisahkan komponen pajak.
7. **Unrealized P/L:** `shares_held × (market_price - average_cost_per_share)`. Jika harga stale/unavailable, tandai nilai estimasi atau jangan tampilkan sebagai real-time.
8. **Kas sistem:** opening cash + signed cash events + trade cash legs + dividend net receipts + rights cash legs + fees/charges. Tidak memposting satu event dua kali; setiap posting punya idempotency key.
9. **Ekuitas/total aset:** kas + nilai pasar saham + nilai hak yang dapat dinilai menurut kebijakan; HMETD tidak boleh dihitung dua kali bersama saham hasil exercise.
10. **Modal eksternal bersih:** modal awal + setoran - penarikan; bukan laba investasi.
11. **Dividen:** net = gross - tax - other charges. Pembayaran masuk kas satu kali dan pendapatan investasi satu kali; return engine mencegah duplikasi.
12. **HMETD diterima:** eligible shares × new-share ratio / old-share ratio. Pembulatan mengikuti prospektus/ketentuan event; pecahan dicatat sebagai fractional entitlement/fractional cash, tidak otomatis dibulatkan naik.
13. **Tebus HMETD:** saham baru menambah kuantitas; basis tambah harga exercise × jumlah saham + modal HMETD yang dialokasikan ke saham baru + biaya yang relevan. Harga beli hak tidak boleh hilang atau ditambahkan dua kali.
14. **Jual HMETD:** realized P/L = hasil jual neto hak - basis biaya hak yang dilepas. **Hangus:** rugi = basis biaya hak yang dihapus.
15. **TERP:** `(old_shares × cum_price + new_shares × exercise_price)/(old_shares + new_shares)`. Nilai teori, bukan harga pasar.
16. **Split/reverse/bonus:** jumlah dan basis per unit berubah sesuai rasio, total basis historis dipertahankan kecuali aksi menyatakan ada consideration lain; harga transaksi asli tetap tidak diubah.
17. **Transfer saham:** source basis dialokasikan proporsional ke saham transfer; receiving account menerima kuantitas dan basis itu. Tidak mencatat jual/beli maupun consolidated P/L.
18. **Return vs IHSG:** gunakan TWR bila valuasi pada setiap external flow tersedia; jika tidak, Modified Dietz dengan tanggal/jumlah arus masuk dan keluar. Jangan membandingkan perubahan nilai aset mentah dengan indeks ketika ada top up/withdrawal.
19. **Ukuran posisi:** risiko per saham = entry - stop; maksimum jumlah = floor(risk_budget / (risk_per_share × lot_size + estimasi biaya per lot)), dibatasi kas dan maksimum bobot.

## 9. Aturan HMETD: data dan strategi

Simpan event rights issue terpisah dari rights transactions. Satu aksi dapat menyentuh beberapa akun. Setiap entitlement memiliki source: free entitlement, purchased right, correction; rights event memakai quantity signed dan cash legs eksplisit. Exercise mengalokasikan entitlement dan basis hak ke saham baru; harga exercise menjadi tambahan basis. Untuk self-funded, simulasi menghitung net proceeds rights sale setelah fee dibanding cash exercise; simulasi tidak membuat ledger event.

Enam simulasi: tebus semua; jual semua hak; tebus/jual sebagian; self-funded; biarkan hangus; jual saham lama. Bandingkan dana keluar/masuk, jumlah saham, basis akhir, harga rata-rata, estimasi nilai posisi, risiko/asumsi. Rekomendasi hanya berupa parameter/peringatan; tidak menyatakan pasti untung.

## 10. Status implementasi dan batas

1. **Tersedia:** setup/login satu pemilik, master sekuritas/akun/saham/sektor, beli/jual/edit/batal, Average Cost, posisi dan kas, input harga manual, rekonsiliasi, HMETD ledger/exercise/simulasi, dividen, corporate action, transfer, watchlist, trading plan, kalkulator ukuran posisi, review, dashboard, snapshot, laporan CSV, dan return Modified Dietz antar snapshot lengkap.
2. **Impor workbook yang sudah dilakukan:** 265 transaksi, 34 arus kas, 4 dividen, 4 event HMETD ENRG, 2 koreksi kas terkait hak, 1 exercise HMETD, 2 posisi awal rekonsiliasi, dan 1 reverse split ENRG sebagai riwayat tanpa penyesuaian posisi kedua kali. Detail angka dan asumsi mengikuti catatan di bawah.
3. **Masih perlu pengembangan/integrasi:** impor file generik dengan preview/mapping, ekspor XLSX/PDF, sinkronisasi harga vendor dan benchmark IHSG, return harian/bulanan/tahunan lengkap, kalender/pengingat, estimasi pajak yang tervalidasi, serta backup/restore otomatis. Fitur bergantung vendor memerlukan pemilihan sumber dan kredensial/API.
4. **Operasional:** jalankan `scripts/start-local.ps1`; simpan backup MySQL terjadwal di media terpisah sebelum mengandalkan aplikasi sebagai arsip tunggal. Jangan masukkan nomor RDN; enkripsi field rahasia belum dibuat.

## 11. Kriteria penerimaan Tahap 1

- User, broker, akun, sektor, dan master saham memiliki relasi, constraint, timestamp, serta isolasi user.
- Setup pemilik satu kali, login/logout, expiry/revocation sesi, proteksi origin, dan lockout percobaan login.
- Tarif fee dan ukuran lot dapat dikonfigurasi; nilai sensitif tidak disimpan sebagai plaintext.
- Migrasi dapat diterapkan ke MySQL; seed tidak membuat transaksi fiktif.
- Login dan semua endpoint membatasi data ke pemilik yang terautentikasi.
- Migrasi teruji di database bersih dan dapat di-rollback/restore sesuai prosedur.

### Implementasi fondasi yang sudah disiapkan

- Halaman awal setup/login dan master data berada di `web/src/app/page.tsx`, `web/src/components/AuthGate.tsx`, dan `web/src/components/MasterSetup.tsx`.
- API tersedia untuk setup/login/logout/session dan create/list sekuritas, akun, sektor, serta saham di `web/src/app/api/`.
- Setup memakai token rahasia (`SETUP_TOKEN`), hanya membuat satu pemilik per instalasi, dan menyimpan hash kata sandi/session token. Akun sekuritas belum menerima nomor RDN karena enkripsi rahasia belum diimplementasikan.
- Tarif fee dimasukkan sebagai persentase UI dan dikonversi menjadi rasio decimal menggunakan aritmetika string/integer.
- `web/src/domain/trades.ts` adalah mesin hitung murni: gross, snapshot fee, kas bersih, Average Cost, HPP, realized P/L, posisi akhir, dan rebuild kronologis. Posisi dihitung per akun sekuritas + saham.
- Fee estimasi membulatkan tiap komponen ke rupiah penuh mengikuti mode akun (`half_up`, `up`, `down`). Fee aktual bisa dimasukkan per komponen. Semua angka perhitungan menggunakan `decimal.js`; fee/rate yang digunakan tersimpan sebagai snapshot.
- Migrasi Tahap 2 adalah `database/migrations/0002_stock_trades.sql`. API transaksi mewajibkan idempotency key, mengunci akun dalam transaksi database, menolak oversell, dan menghitung ulang transaksi berikutnya untuk edit/batal. Pembatalan tidak menghapus baris.
- Migrasi Tahap 3 `database/migrations/0003_cash_prices_reconciliation.sql` menyimpan mutasi kas, harga, dan rekonsiliasi aktual versus sistem tanpa mengoreksi ledger otomatis. Migrasi Tahap 4 awal `database/migrations/0004_rights_issues.sql` menyimpan detail aksi, entitlement per akun, serta ledger HMETD.
- Migrasi Tahap 5 `database/migrations/0005_import_opening_positions.sql` menambahkan jenis entry posisi pembuka dan tebus HMETD yang menghitung modal saham tanpa membuat arus kas fiktif.
- `web/src/domain/rights.ts` menghitung TERP dan enam proyeksi parameter. `web/src/domain/rights-ledger.ts` mereplay saldo hak, basis hak, realisasi jual, dan hak hangus secara kronologis. `web/src/components/RightsPlanner.tsx` menyediakan simulasi strategi; `web/src/components/RightsLedger.tsx` dan `/api/rights-issues` menyediakan registrasi aksi, event HMETD, penebusan, dan perhitungan entitlement per akun dari replay transaksi saham pada tanggal pencatatan. Fraksi entitlement dibulatkan mengikuti aturan aksi; mode official menolak hasil pecahan sampai aturan ditetapkan. Penebusan mengurangi saldo hak, merekam pembayaran pada ledger transaksi, menerbitkan saham dengan entry khusus, serta memindahkan basis hak rata-rata ke HPP saham baru dalam satu transaksi database. Migrasi `0006_rights_basis.sql` menyimpan biaya basis HMETD yang dipakai dan laba/rugi terealisasi.
- Data workbook lokal telah diimpor: 265 transaksi saham (161 beli, 104 jual), 34 arus dana, 4 dividen, 2 koreksi kas untuk beli/jual HMETD, dan 1 tebus HMETD ENRG. Reverse split ENRG 2:1 telah dinormalisasi pada transaksi historis sebelum tanggal efektif; event aksi korporasi sumber workbook juga dicatat sebagai riwayat applied tanpa membentuk penyesuaian posisi kedua kali.
- Dua posisi pembuka direkonsiliasi: JPFA 200 lembar di KB Valbury dengan HPP Rp0 sesuai baris penjualan workbook; ENRG 450 lembar dengan HPP Rp493.578,688 hasil inferensi dari HPP penjualan workbook. HPP penjualan ENRG 3.700 lembar setelah impor adalah Rp4.058.313,657, sama dengan workbook. Karena posisi awal ENRG tersebut menutup oversell 450 lembar di sumber, posisi akhir sistem 3.800 lembar; sheet Portofolio sumber masih menampilkan 3.350 lembar karena transaksi jualnya melebihi posisi yang tercatat.
- Verifikasi database menunjukkan saldo kas sistem Stockbit Rp6.435,15 dan KB Valbury Rp464.052,50, sama dengan angka pada sheet Posisi Dana workbook. TypeScript check terakhir lulus; migrasi dan alur ini sudah dijalankan pada MySQL lokal.

### Batas pekerjaan saat ini

Workbook dengan fee aktual, posisi pembuka rekonsiliasi, aksi HMETD, dividen, dan reverse split sudah tercatat pada database lokal. Empat event RI ENRG ditampilkan di ledger HMETD dan tebusan ditautkan ke entry saham; koreksi kas tidak digandakan. Rasio aksi 1:1 dan entitlement 450 dicatat sebagai inferensi dari posisi pasca reverse split serta jumlah hak pada workbook, dengan status draft dan catatan verifikasi prospektus. Posisi awal JPFA 200 lembar menggunakan HPP workbook Rp0; ENRG 450 lembar menggunakan HPP inferensi Rp493.578,688. Ini adalah asumsi sumber, bukan konfirmasi broker.

Harga dan nilai pasar adalah hasil input manual terakhir, bukan harga real-time. Modified Dietz hanya dihitung di antara dua snapshot gabungan tanpa posisi yang kehilangan harga; cash flows eksternal memakai tanggal posting. Data net dividend workbook tidak memuat bruto, pajak, atau DPS. Laporan pajak hanya ekstraksi data ledger yang tersedia, bukan perhitungan kewajiban pajak tervalidasi. CSV dapat dibuka di spreadsheet, tetapi impor/ekspor XLSX/PDF khusus belum dibuat. Belum ada backup otomatis; lakukan salinan database sebelum pemeliharaan besar.

