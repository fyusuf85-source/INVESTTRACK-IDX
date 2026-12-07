# InvestTrack IDX

Aplikasi pencatatan portofolio saham IDX untuk pemakaian pribadi: transaksi, kas, harga pasar, dividen, HMETD/right issue, watchlist, rekonsiliasi, laporan, dan snapshot performa.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript strict
- MySQL 8.4 LTS dengan `mysql2`
- `decimal.js` untuk perhitungan uang dan harga
- Node.js test runner melalui `tsx`

## Menjalankan aplikasi

```powershell
cd web
npm install
npm run migrate:local
npm run dev
```

Buka `http://localhost:3000`. Saat pertama kali dijalankan, aplikasi meminta pembuatan akun pemilik menggunakan `SETUP_TOKEN` dari `web/.env.local`.

Perintah penting:

| Perintah | Kegunaan |
|---|---|
| `npm run dev` | Menjalankan server pengembangan |
| `npm run build` | Build produksi |
| `npm run typecheck` | Pemeriksaan TypeScript |
| `npm test` | Unit test domain dan parser harga |
| `scripts\test-integration.ps1` | Integration test API dengan MySQL sementara |
| `npm run test:integration` | Integration test API memakai `TEST_DATABASE_URL` |
| `npm run migrate:local` | Menerapkan migrasi database lokal |

## Harga pasar

Harga diambil dari **Yahoo Finance chart API** untuk simbol `TICKER.JK`. Setiap titik harga menyimpan waktu observasi dari bursa, bukan waktu script dijalankan.

- Batas harga dianggap **stale** adalah lebih dari **7 hari**.
- Harga yang gagal diambil **tidak ditulis** ke database. Nilai lama tetap dipakai dan indikator umur harga di dashboard akan menandainya.
- Harga yang lebih lama dari titik tersimpan tidak menimpa harga yang lebih baru.
- Harga provider lama yang melewati 7 hari otomatis ditandai `stale`.
- Sinkronisasi berjalan atomik: harga dan audit trail ditulis dalam satu transaksi.
- Setelah sync berhasil, snapshot portofolio harian dibuat otomatis (satu snapshot per hari).

Perintah manual:

```powershell
# Pratinjau tanpa menulis ke database
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto-sync-prices.ps1 -DryRun

# Sinkronisasi sungguhan + snapshot portofolio harian
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto-sync-prices.ps1

# Saham tertentu saja
cd web
npx tsx scripts/sync-market-prices.mts --tickers=ADRO,MEDC

# Snapshot manual (default: pemilik aktif)
npx tsx scripts/create-snapshot.mts
npx tsx scripts/create-snapshot.mts --all-users --force
```

Log tersimpan di `logs/app-YYYY-MM-DD.log` (JSONL) dan `logs/price-sync-*.log`, dan disimpan selama 30 hari.

### Jadwal otomatis

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\register-scheduled-sync.ps1
```

Task `InvestTrackIDXAutoSync` berjalan setiap hari pukul **07:00** waktu lokal.

## Backup database dan uji restore (Restore Drill)

Backup memakai `mysqldump` dengan `--single-transaction`, menghasilkan file `.sql` dan checksum `.sha256` di folder `backups/`. Setiap backup dicatat ke riwayat operasional (`job_runs`) untuk pemantauan kesehatan sistem.

```powershell
# Backup manual (retensi default 14 hari)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto-backup.ps1

# Retensi khusus
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\auto-backup.ps1 -Keep 30

# Uji restore backup (menjalankan instans MySQL sementara, memvalidasi SHA256, memulihkan dump, memeriksa 11 tabel inti, dan menjalankan 5 query integritas)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\verify-backup.ps1

# Restore langsung ke database utama
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\restore-local.ps1 -BackupFile "backups\investtrack-YYYYMMDD-HHMMSS.sql"
```

Log backup dan restore tersimpan di `logs/` dan disimpan selama 30 hari.

### Jadwal otomatis

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\register-scheduled-backup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\register-scheduled-restore-drill.ps1
```

- Task `InvestTrackIDXDailyBackup` berjalan setiap hari pukul **23:30** waktu lokal.
- Task `InvestTrackIDXRestoreDrill` berjalan setiap 4 minggu pada hari Minggu pukul **09:00**.

## Status operasional dan penanganan error

- **Status Operasional Dashboard**: Ringkasan dashboard menampilkan status sinkronisasi harga, backup, dan uji restore secara real-time (`/api/jobs`). Jika ada tugas yang gagal atau terlambat melebihi batas waktu (misalnya 26 jam untuk sync dan backup, 35 hari untuk restore drill), dashboard menampilkan peringatan.
- **Error Boundaries**: Next.js App Router dilengkapi `error.tsx`, `global-error.tsx`, `loading.tsx`, dan `not-found.tsx` agar kesalahan render tidak merusak halaman secara fatal. Error klien secara otomatis dikirim ke endpoint terautentikasi `/api/log/client-error` dan dicatat ke `logs/app-YYYY-MM-DD.log`.
- **Server Instrumentation**: `onRequestError` menangkap unhandled error pada server components dan route handlers untuk dicatat ke file log harian.

## Pemulihan pemilik

Jika `app_instance` menunjuk ke akun yang salah (misalnya karena setup ulang), gunakan script pemulihan. Script berjalan sebagai **dry-run** secara default dan mencatat audit trail.

```powershell
cd web
npx tsx scripts/restore-owner.mts --email=nama@contoh.com
npx tsx scripts/restore-owner.mts --email=nama@contoh.com --copy-password-from-current-owner --apply
```

Script akan menolak pemilik lama yang masih memiliki data transaksi kecuali dijalankan dengan `--force`. Semua sesi lama dicabut setelah pemulihan.

## Keamanan akun

Menu **Akun & keamanan** di aplikasi memungkinkan pemilik mengganti kata sandi. Aturannya:

- Kata sandi baru minimal **12 karakter** dan harus berbeda dari kata sandi saat ini.
- Perubahan kata sandi, pencabutan sesi, dan audit trail berjalan atomik.
- Semua sesi lain otomatis dicabut; sesi perangkat yang sedang dipakai tetap aktif.
- Percobaan login yang gagal untuk akun tersebut direset setelah kata sandi berubah.
- Audit event `password_changed` menyimpan jumlah sesi yang dicabut, bukan kata sandi.

Endpoint: `POST /api/auth/change-password` dengan body `{ "currentPassword": "...", "newPassword": "..." }`.

## Integration test API

Integration test menjalankan route handler sebenarnya terhadap database MySQL khusus test, bukan database utama. Test akan **menolak** database yang namanya tidak mengandung `test` atau sama dengan `DATABASE_URL` utama.

Cara termudah di Windows (membuat MySQL sementara otomatis, tanpa menyentuh database utama):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-integration.ps1
```

Atau memakai database test yang sudah disiapkan:

```powershell
$env:TEST_DATABASE_URL = "mysql://user:password@127.0.0.1:3306/investtrack_idx_test"
cd web
npm run test:integration
```

Test mencakup setup pemilik, login, pembatasan origin, sesi, batas akses API portofolio, validasi ubah kata sandi, pencabutan sesi lain, dan audit trail.

## Integritas data harga

Migrasi `0009_market_data_integrity.sql` menghapus harga fiktif yang pernah ditulis oleh script sinkronisasi lama (harga hardcoded berlabel provider) beserta snapshot sistem yang terbentuk saat harga fiktif tersebut masih menjadi harga terbaru. Setelah migrasi, jalankan sinkronisasi nyata dan simpan snapshot baru agar riwayat performa dimulai dari data yang dapat dipertanggungjawabkan.

## Struktur singkat

```text
database/migrations/     Skema dan remediasi data
web/src/app/api/         Route API
web/src/components/      Antarmuka
web/src/domain/          Logika transaksi dan HMETD
web/src/lib/             Database, autentikasi, market data
web/integration-tests/   Integration test route API
web/scripts/             Import, migrasi, sinkronisasi harga
scripts/                 Otomasi Windows (sync, backup, restore, integration test)
```
