# MASTER PROMPT PEMBANGUNAN APLIKASI
# INVESTTRACK IDX
## Personal Investment & Trading Management System
### Multi-Sekuritas | Portfolio Management | Right Issue | Trading Journal

---

## A. PERAN DAN TANGGUNG JAWAB

Bertindaklah sebagai tim pengembang perangkat lunak profesional yang terdiri dari:

1. Senior Software Architect.
2. Senior Full-Stack Developer.
3. Database Engineer.
4. Financial System Analyst.
5. Investment Portfolio Analyst.
6. UI/UX Designer.
7. Quality Assurance Engineer.

Tugas Anda adalah merancang dan membangun aplikasi manajemen investasi dan pencatatan transaksi saham di Bursa Efek Indonesia (BEI/IDX).

Aplikasi ini bukan sekadar aplikasi pencatatan beli dan jual saham. Aplikasi harus menjadi sistem terpadu untuk mengelola seluruh aktivitas investasi, memantau portofolio di berbagai sekuritas, menghitung keuntungan dan kerugian, mengelola aksi korporasi, serta membantu mengevaluasi keputusan investasi.

Gunakan file Excel **Jurnal_Saham_IDX.xlsx** yang disertakan sebagai referensi utama dalam memahami alur bisnis, struktur pencatatan, dan fitur yang harus dipertahankan. Analisis workbook asli sebelum menetapkan pemetaan migrasi. Jangan menganggap nama sheet atau kolom yang belum diverifikasi sebagai struktur yang pasti.

Jangan sekadar menyalin tampilan Excel. Kembangkan menjadi aplikasi profesional dengan database terstruktur, perhitungan otomatis, validasi transaksi, audit trail, dan antarmuka modern.

## B. TUJUAN UTAMA

Aplikasi harus mampu:

1. Mencatat transaksi saham dari beberapa sekuritas dalam satu aplikasi.
2. Mengetahui kepemilikan saham berdasarkan sekuritas maupun gabungan seluruh sekuritas.
3. Menghitung modal, harga rata-rata, HPP, realized P/L, dan unrealized P/L secara akurat.
4. Mengelola Right Issue (HMETD) secara menyeluruh.
5. Membandingkan berbagai strategi pelaksanaan right issue.
6. Mencatat dividen, saham bonus, stock split, reverse split, dan aksi korporasi lainnya.
7. Mencatat setoran, penarikan, dan perpindahan dana.
8. Mencatat transfer saham antar-sekuritas.
9. Mengelola watchlist dan rencana trading.
10. Mengukur risiko dan menentukan ukuran posisi.
11. Mengevaluasi kualitas keputusan trading.
12. Menyediakan laporan investasi harian, bulanan, tahunan, dan sepanjang periode investasi.
13. Membandingkan performa portofolio dengan IHSG.
14. Menyediakan laporan pajak sebagai bantuan administrasi.
15. Menyimpan seluruh histori transaksi tanpa batasan jumlah catatan yang ditentukan secara kaku.

## C. PLATFORM DAN TEKNOLOGI

Bangun aplikasi berbasis web yang:

- Responsive dan nyaman digunakan melalui komputer, tablet, maupun HP Android.
- Memiliki desain modern, profesional, minimalis, dan elegan.
- Menggunakan database relasional.
- Memiliki sistem autentikasi yang aman.
- Mendukung backup dan pemulihan data.
- Memiliki struktur kode modular dan mudah dikembangkan.
- Mendukung ekspor laporan ke Excel, PDF, dan CSV.

Utamakan:
- Frontend: React atau Next.js dengan TypeScript.
- UI: Tailwind CSS dan komponen antarmuka profesional.
- Backend: API terstruktur dengan validasi server-side.
- Database: PostgreSQL.
- Grafik: library chart profesional.
- Deployment: mendukung cloud hosting.

Jika lingkungan pembangunan sudah menyediakan teknologi tertentu, gunakan teknologi tersebut secara konsisten dan jangan mengganti stack tanpa alasan teknis yang kuat.

## D. STRUKTUR MODUL APLIKASI

### 1. Dashboard Utama

Dashboard harus memberikan gambaran menyeluruh kondisi investasi.

**Ringkasan aset**
- Total modal disetor bersih.
- Total nilai pasar saham.
- Total saldo kas seluruh RDN.
- Total nilai aset.
- Total keuntungan/kerugian belum direalisasikan.
- Total keuntungan/kerugian terealisasi.
- Total dividen diterima.
- Total biaya transaksi.
- Total hasil investasi sejak awal.

**Ringkasan performa**
- Return portofolio (%).
- Return bulan berjalan.
- Return tahun berjalan.
- Win rate transaksi.
- Jumlah transaksi.
- Jumlah saham yang dimiliki.
- Jumlah saham dalam watchlist.
- Jumlah right issue aktif.
- Jumlah hak HMETD yang belum diselesaikan.

**Grafik**
- Perkembangan nilai portofolio.
- Perkembangan modal dan aset.
- Realized P/L dan unrealized P/L.
- Komposisi portofolio berdasarkan saham.
- Komposisi berdasarkan sektor.
- Komposisi berdasarkan sekuritas.
- Pendapatan dividen per bulan.
- Performa bulanan dan tahunan.

Sediakan filter:
- Semua sekuritas.
- Sekuritas tertentu.
- Semua saham.
- Saham tertentu.
- Rentang tanggal.
- Bulanan, triwulanan, dan tahunan.

Seluruh angka harus berasal dari database dan perhitungan sistem, bukan angka statis.

### 2. Manajemen Sekuritas

Sediakan pengelolaan beberapa perusahaan sekuritas.

Contoh sekuritas:
- Stockbit.
- KB Valbury.
- Ajaib.
- KOINS Mobile.
- Tuntun.
- Sekuritas lainnya.

Data sekuritas:
- Nama sekuritas.
- Kode atau identitas akun.
- Nomor RDN (opsional dan dilindungi).
- Nama broker.
- Fee beli.
- Fee jual.
- Pajak transaksi.
- Biaya tambahan.
- Saldo kas aktual.
- Saldo kas hasil perhitungan sistem.
- Status akun.

Ketentuan:
1. Jumlah sekuritas tidak dibatasi lima.
2. Setiap sekuritas memiliki tarif biaya sendiri.
3. Tarif fee dapat berbeda sesuai jenis transaksi.
4. Fee harus bisa diubah sesuai ketentuan broker.
5. Tarif yang digunakan pada transaksi lama harus tetap tersimpan sebagai snapshot.
6. Satu kode saham dapat dimiliki di beberapa sekuritas.
7. Setiap transaksi wajib memiliki identitas sekuritas.

Jangan mencampurkan saldo dan kepemilikan antarsekuritas ketika pengguna melihat rincian per akun.

### 3. Modul Transaksi Saham

Buat modul untuk mencatat transaksi beli dan jual.

Jenis transaksi:
- BELI.
- JUAL.

Data transaksi:
- Nomor transaksi otomatis.
- Tanggal dan waktu.
- Sekuritas.
- Kode saham.
- Nama emiten.
- Jenis transaksi.
- Jumlah lot.
- Jumlah lembar.
- Harga per lembar.
- Nilai bruto.
- Fee broker.
- Pajak dan pungutan lainnya.
- Nilai bersih.
- Catatan transaksi.
- Strategi atau kategori alasan transaksi.
- Lampiran bukti transaksi (opsional).

Perhitungan otomatis:

Jumlah lembar = lot × 100, dengan ukuran lot yang dapat dikonfigurasi.

Nilai bruto = jumlah lembar × harga.

Untuk pembelian:

Total biaya pembelian = nilai bruto + seluruh biaya transaksi.

Untuk penjualan:

Hasil penjualan bersih = nilai bruto - seluruh biaya transaksi.

Hitung HPP berdasarkan metode Average Cost (weighted average cost), dengan memperhatikan biaya pembelian.

Ketika terjadi penjualan:
- Sistem menghitung HPP saham yang dijual.
- Menghitung realized profit/loss.
- Mengurangi jumlah kepemilikan.
- Memperbarui modal tersisa.
- Memperbarui harga rata-rata.
- Memperbarui saldo kas.

Gunakan metode biaya rata-rata tertimbang sebagai metode utama.

Jangan menggunakan FIFO untuk sebagian transaksi dan Average Cost untuk transaksi lainnya.

Jika pengguna menjual melebihi kepemilikan, sistem harus menolak transaksi kecuali terdapat mekanisme khusus yang memang diaktifkan.

Sediakan fitur:
- Tambah transaksi.
- Edit transaksi dengan audit trail.
- Pembatalan transaksi.
- Duplikasi transaksi.
- Pencarian berdasarkan kode saham.
- Filter sekuritas.
- Filter tanggal.
- Impor transaksi melalui Excel/CSV.
- Ekspor transaksi.
- Unggah bukti transaksi.

Setiap transaksi yang telah disimpan harus memperbarui seluruh posisi dan laporan secara otomatis.

### 4. Modul Portofolio

Tampilkan kepemilikan saham dengan dua perspektif:

**A. Portofolio gabungan**

Menggabungkan saham yang sama dari seluruh sekuritas untuk melihat eksposur investasi secara keseluruhan.

**B. Portofolio per sekuritas**

Menampilkan kepemilikan saham berdasarkan broker tempat saham disimpan.

Kolom informasi:
- Kode saham.
- Nama emiten.
- Sektor.
- Sekuritas.
- Jumlah lot.
- Jumlah lembar.
- Total modal.
- Harga rata-rata.
- Harga pasar.
- Nilai pasar.
- Unrealized P/L.
- Unrealized P/L (%).
- Bobot dalam portofolio.
- Target harga.
- Stop loss.
- Status posisi.

Sistem harus mendukung:
- Average up.
- Average down.
- Penjualan sebagian.
- Penjualan seluruh saham.
- Penggabungan posisi gabungan.
- Pemisahan posisi per sekuritas.
- Riwayat harga rata-rata.
- Riwayat perubahan kepemilikan.

Harga pasar harus dapat diperoleh dari penyedia data yang tersedia atau diinput manual.

Setiap harga harus menyimpan:
- Sumber data.
- Waktu pembaruan.
- Status harga.
- Harga terakhir yang berhasil diperoleh.

Jika data harga tidak tersedia, jangan menampilkan harga lama seolah-olah real-time.

### 5. Modul Khusus Right Issue / HMETD

Modul ini merupakan salah satu fitur utama dan harus dikembangkan secara mendalam.

Buat pengelolaan right issue dari awal sampai selesai.

#### A. Registrasi Right Issue

Data yang dicatat:
- Kode saham.
- Nama emiten.
- Sekuritas tempat saham dimiliki.
- Rasio saham lama.
- Rasio saham baru.
- Harga pelaksanaan.
- Harga cum date.
- Cum date.
- Ex date.
- Recording date.
- Distribution date.
- Periode perdagangan HMETD.
- Akhir pelaksanaan.
- Harga HMETD di pasar.
- Harga saham setelah ex date.
- Prospektus atau keterbukaan informasi.
- Catatan dan sumber informasi.

Sistem harus bisa mengelola lebih dari satu right issue pada waktu yang bersamaan.

#### B. Perhitungan Hak HMETD

Hitung otomatis:
- Jumlah saham lama.
- Rasio hak.
- Jumlah HMETD yang diperoleh.
- Jumlah lembar saham baru yang berhak ditebus.
- Jumlah lot yang dapat dibeli.
- Pecahan hak.
- Hak yang belum digunakan.

Rumus dasar:

Hak HMETD = Saham lama yang memenuhi syarat × Rasio saham baru / Rasio saham lama.

Perhitungan harus mengikuti ketentuan pembagian hak dan pembulatan resmi dari aksi korporasi terkait.

Jangan mengasumsikan semua pecahan hak otomatis dibulatkan ke atas.

#### C. Jenis Transaksi HMETD

Sediakan jenis transaksi berikut:
1. Terima hak.
2. Beli HMETD.
3. Jual HMETD.
4. Tebus HMETD.
5. Hak hangus.
6. Koreksi hak.
7. Penyesuaian karena aksi korporasi.

Setiap kejadian dicatat sebagai transaksi terpisah.

#### D. Strategi Right Issue

Sediakan kalkulator untuk membandingkan minimal enam strategi.

**Strategi 1: Tebus seluruh hak**
- Hitung kebutuhan dana.
- Hitung jumlah saham baru.
- Hitung total modal setelah penebusan.
- Hitung harga rata-rata baru.
- Hitung proyeksi nilai investasi.

**Strategi 2: Jual seluruh HMETD**
- Hitung hak yang dijual.
- Hitung estimasi hasil penjualan.
- Kurangi fee transaksi.
- Hitung keuntungan/kerugian dari HMETD.
- Pertahankan saham lama.

**Strategi 3: Tebus sebagian dan jual sebagian**
- Tentukan persentase hak yang ditebus.
- Tentukan persentase hak yang dijual.
- Hitung dana yang dibutuhkan.
- Hitung hasil penjualan HMETD.
- Hitung jumlah saham baru.
- Hitung harga rata-rata gabungan.

**Strategi 4: Self-funded**

Gunakan hasil penjualan sebagian HMETD untuk membiayai penebusan sebagian hak lainnya.

Tampilkan:
- Hasil penjualan HMETD.
- Biaya tebus.
- Kekurangan dana.
- Kelebihan dana.
- Persentase hak yang bisa ditebus tanpa tambahan modal.

**Strategi 5: Diamkan atau biarkan hak hangus**
- Hitung nilai hak yang berpotensi hilang.
- Hitung modal hak yang hangus.
- Tampilkan dampak terhadap nilai investasi.

**Strategi 6: Jual saham lama**
- Simulasikan penjualan saham lama sebelum atau selama periode right issue.
- Hitung nilai penjualan bersih.
- Bandingkan dengan strategi mempertahankan saham dan menebus HMETD.

#### E. Perhitungan TERP

Sediakan perhitungan Theoretical Ex-Rights Price.

Rumus:

TERP = [(Saham lama × Harga cum) + (Saham baru × Harga pelaksanaan)] / (Saham lama + Saham baru).

Tampilkan:
- Harga cum.
- Harga tebus.
- Rasio right issue.
- TERP.
- Nilai teoritis HMETD.
- Perkiraan harga ex-right.
- Selisih harga pasar terhadap TERP.

Nilai teoritis harus diberi label sebagai estimasi, bukan harga pasar yang pasti.

Jika harga pasar HMETD tersedia, tampilkan perbandingan antara nilai teoritis dan harga aktual.

#### F. Perbandingan Strategi

Buat tabel perbandingan:
- Strategi.
- Dana tambahan.
- Dana hasil penjualan HMETD.
- Jumlah saham baru.
- Jumlah saham akhir.
- Total modal.
- Harga rata-rata akhir.
- Nilai pasar estimasi.
- Potensi untung/rugi.
- Risiko.
- Catatan keputusan.

Sediakan rekomendasi berbasis parameter dan asumsi pengguna, bukan keputusan investasi otomatis.

Jangan menyatakan suatu strategi pasti menguntungkan.

#### G. Kalender Right Issue

Tampilkan kalender khusus untuk:
- Cum date.
- Ex date.
- Recording date.
- Distribution date.
- Awal perdagangan HMETD.
- Akhir perdagangan HMETD.
- Akhir penebusan.

Berikan notifikasi untuk jadwal yang mendekati atau sudah lewat.

#### H. Integrasi Right Issue dengan Portofolio

Setiap penebusan HMETD harus otomatis:
- Mengurangi saldo kas sekuritas.
- Menambah kepemilikan saham.
- Menambah modal saham.
- Memperbarui harga rata-rata.
- Memperbarui nilai portofolio.

Pembelian HMETD harus dibedakan dari penebusan HMETD.

Pembelian HMETD menambah persediaan hak dan modal hak, sedangkan penebusan mengubah hak menjadi saham baru dengan tambahan pembayaran pelaksanaan.

Jangan sampai biaya pembelian hak dihitung dua kali atau tidak masuk dalam HPP saham baru.

Hak yang dijual harus menghasilkan laba/rugi berdasarkan modal hak yang digunakan.

Hak yang hangus harus menghasilkan pengakuan kerugian sesuai metode alokasi modal hak.

Sistem harus menyimpan hubungan antara right issue, transaksi HMETD, dan saham hasil penebusan.

### 6. Modul Dividen

Data:
- Tanggal pengumuman.
- Tanggal cum dividend.
- Tanggal ex dividend.
- Recording date.
- Payment date.
- Kode saham.
- Sekuritas.
- Jumlah saham yang berhak.
- DPS.
- Dividen bruto.
- Pajak.
- Biaya lainnya.
- Dividen bersih.
- Catatan.

Tampilkan:
- Dividen per saham.
- Total dividen.
- Dividen per sekuritas.
- Dividen per tahun.
- Dividen 12 bulan terakhir.
- Dividend yield.
- Yield on Cost.
- Proyeksi dividen tahunan.

Dividen yang sudah diterima harus masuk ke saldo kas dan laporan hasil investasi tepat satu kali.

### 7. Modul Aksi Korporasi

Kelola:
- Stock split.
- Reverse split.
- Saham bonus.
- Rights issue.
- Cash dividend.
- Stock dividend.
- Perubahan kode saham.
- Merger.
- Delisting.
- Aksi korporasi lainnya.

Untuk stock split dan reverse split:
- Perbarui jumlah lembar.
- Sesuaikan harga rata-rata.
- Pertahankan total modal.
- Simpan histori sebelum dan sesudah aksi.

Jangan mengubah harga transaksi historis asli.

Sediakan histori aksi korporasi dan hubungan dengan posisi saham.

### 8. Modul Transfer Saham Antar-Sekuritas

Catat perpindahan saham dari satu broker ke broker lainnya.

Data:
- Tanggal transfer.
- Kode saham.
- Sekuritas asal.
- Sekuritas tujuan.
- Jumlah lot.
- Jumlah lembar.
- Harga rata-rata asal.
- Biaya transfer.
- Nomor referensi.
- Catatan.

Ketentuan:

Transfer bukan transaksi jual dan beli.

Transfer tidak boleh:
- Menambah keuntungan.
- Mengurangi modal investasi.
- Menghasilkan realized P/L.
- Mengubah total kepemilikan saham gabungan.

Harga rata-rata dan modal harus dipertahankan.

Jika ada biaya transfer, catat secara terpisah sesuai kebijakan akuntansi yang digunakan.

### 9. Modul Arus Dana

Catat:
- Modal awal.
- Setoran/top up.
- Penarikan.
- Biaya administrasi.
- Bunga RDN.
- Pemasukan lain.
- Koreksi saldo.

Setiap arus dana harus terkait dengan sekuritas.

Sistem membedakan:
- Modal yang disetor.
- Penarikan modal.
- Pendapatan investasi.
- Biaya investasi.
- Saldo kas.

Jangan menganggap top up sebagai keuntungan.

### 10. Modul Watchlist

Fitur:
- Kode saham.
- Nama emiten.
- Sektor.
- Harga sekarang.
- Harga manual.
- Target beli.
- Target jual.
- Support.
- Resistance.
- Harga tertinggi 52 minggu.
- Harga terendah 52 minggu.
- Alasan masuk watchlist.
- Strategi.
- Status.

Status:
- Menunggu.
- Mendekati target.
- Sudah mencapai target.
- Siap dianalisis.
- Tidak menarik.
- Dihapus.

### 11. Modul Rencana Trading

Setiap transaksi idealnya memiliki rencana sebelum dieksekusi.

Data:
- Tanggal rencana.
- Kode saham.
- Sekuritas.
- Jenis rencana.
- Kategori alasan.
- Tesis investasi.
- Harga masuk.
- Target harga.
- Stop loss.
- Lot rencana.
- Potensi untung.
- Potensi rugi.
- Reward/Risk.
- Syarat keluar.
- Status.

Kategori alasan:
- Fundamental.
- Teknikal.
- Momentum.
- Volume.
- Bandarmologi.
- Breakout.
- Rebound.
- Dividen.
- Right issue.
- Spekulasi.
- FOMO.
- Lainnya.

Sediakan evaluasi antara rencana dan realisasi transaksi.

### 12. Modul Manajemen Risiko

Buat kalkulator ukuran posisi berdasarkan:
- Total aset.
- Modal yang tersedia.
- Risiko maksimum per transaksi.
- Harga masuk.
- Stop loss.
- Target harga.
- Bobot maksimum per saham.
- Kepemilikan saham saat ini.

Hitung:
- Risiko per lembar.
- Risiko per lot.
- Maksimal lot.
- Maksimal nilai pembelian.
- Potensi kerugian.
- Potensi keuntungan.
- Reward/Risk.

Sediakan peringatan:
- Posisi terlalu besar.
- Risiko melebihi batas.
- Average down tanpa rencana.
- Stop loss tidak tersedia.
- Dana tidak mencukupi.

Semua parameter risiko harus dapat dikonfigurasi.

### 13. Modul Simulasi

Sediakan simulasi:
- Average up.
- Average down.
- Pembelian tambahan.
- Penjualan sebagian.
- Target harga.
- Stop loss.
- Simulasi right issue.
- Perubahan harga pasar.
- Penambahan modal.

Tampilkan perbandingan sebelum dan sesudah simulasi.

Simulasi tidak boleh mengubah data transaksi aktual sebelum pengguna menyetujui dan menyimpan transaksi nyata.

### 14. Modul Evaluasi Trading

Buat evaluasi berdasarkan:
- Bulanan.
- Triwulanan.
- Tahunan.
- Sekuritas.
- Saham.
- Strategi.
- Kategori alasan transaksi.

Indikator:
- Jumlah transaksi.
- Jumlah transaksi menang.
- Jumlah transaksi kalah.
- Win rate.
- Average profit.
- Average loss.
- Profit factor.
- Total realized P/L.
- Rata-rata return.
- Transaksi terbaik.
- Transaksi terburuk.
- Rata-rata holding period.

Buat analisis apakah suatu strategi memberikan hasil yang baik atau buruk berdasarkan histori aktual.

Sediakan jurnal psikologi:
- Alasan masuk.
- Alasan keluar.
- Apakah sesuai rencana?
- Apakah terjadi FOMO?
- Apakah melakukan average down tanpa analisis?
- Kesalahan yang terjadi.
- Pelajaran dari transaksi.

### 15. Modul Posisi Dana dan Rekonsiliasi

Sediakan laporan per sekuritas.

Tampilkan:
- Modal disetor bersih.
- Total pembelian.
- Total penjualan.
- Total biaya.
- Dividen.
- Saldo kas hasil perhitungan.
- Saldo kas aktual.
- Nilai saham.
- Nilai HMETD yang belum terselesaikan.
- Total aset.

Sediakan rekonsiliasi:
- Saldo kas sistem dibandingkan dengan saldo aktual RDN.
- Jumlah saham sistem dibandingkan dengan aplikasi sekuritas.
- Selisih harga rata-rata.
- Selisih nilai portofolio.

Setiap perbedaan harus dapat ditelusuri.

### 16. Modul Laporan

Buat laporan:
1. Laporan transaksi.
2. Laporan pembelian saham.
3. Laporan penjualan saham.
4. Laporan realized P/L.
5. Laporan unrealized P/L.
6. Laporan portofolio.
7. Laporan per sekuritas.
8. Laporan dividen.
9. Laporan right issue.
10. Laporan aksi korporasi.
11. Laporan arus dana.
12. Laporan biaya transaksi.
13. Laporan evaluasi trading.
14. Laporan pajak.
15. Laporan perkembangan kekayaan.

Semua laporan memiliki filter periode dan dapat diekspor ke Excel/PDF.

### 17. Benchmark IHSG

Sediakan perbandingan kinerja investasi dengan IHSG.

Hitung:
- Return portofolio.
- Return IHSG.
- Selisih kinerja.
- Perkembangan modal.
- Performa terhadap benchmark.

Untuk perhitungan return, gunakan metode yang sesuai dengan arus kas eksternal, seperti Time-Weighted Return atau Modified Dietz.

Jangan membandingkan pertumbuhan aset secara langsung jika terdapat top up dan penarikan tanpa penyesuaian arus kas.

### 18. Rekap Pajak

Buat laporan bantuan administrasi pajak.

Tampilkan:
- Penjualan saham.
- Nilai transaksi bruto.
- Estimasi pajak final.
- Fee broker.
- Dividen.
- Pendapatan lain.
- Rekap tahunan.

Tarif pajak harus dapat dikonfigurasi dan tidak boleh dianggap sebagai tarif hukum yang selalu berlaku.

Tandai seluruh perhitungan pajak yang masih berupa estimasi.

Berikan keterangan bahwa laporan perlu dicocokkan dengan bukti transaksi, laporan sekuritas, dan ketentuan DJP yang berlaku.

## E. DESAIN DATABASE

Rancang database relasional yang terstruktur.

Minimal mencakup tabel:
1. users
2. securities
3. security_accounts
4. stock_master
5. sectors
6. transactions
7. transaction_fees
8. stock_lots
9. portfolio_positions
10. dividends
11. cash_flows
12. rights_issues
13. rights_entitlements
14. rights_transactions
15. rights_allocations
16. corporate_actions
17. stock_transfers
18. watchlists
19. trading_plans
20. trading_evaluations
21. price_history
22. portfolio_snapshots
23. reconciliation
24. tax_reports
25. attachments
26. audit_logs
27. app_settings
28. notifications

Tambahkan tabel lain jika diperlukan.

Gunakan:
- Primary key.
- Foreign key.
- Index.
- Constraint.
- Relasi yang jelas.
- Timestamp.
- Soft delete jika diperlukan.

Pastikan data transaksi dan relasi antarentitas tidak mudah rusak.

## F. ATURAN PERHITUNGAN KEUANGAN

Seluruh perhitungan wajib memiliki satu sumber kebenaran.

Buat calculation engine terpusat untuk:
1. Average Cost.
2. HPP.
3. Realized P/L.
4. Unrealized P/L.
5. Fee transaksi.
6. Pajak.
7. Dividen.
8. Saldo kas.
9. Modal disetor.
10. Nilai portofolio.
11. HMETD.
12. TERP.
13. Aksi korporasi.
14. Transfer saham.

Jangan menempatkan rumus keuangan penting hanya di frontend.

Gunakan transaksi database (ACID) agar pembelian, penjualan, penebusan HMETD, dan perubahan posisi berjalan secara konsisten.

Sediakan unit test untuk setiap rumus.

Setiap perhitungan harus dapat dijelaskan melalui rincian komponennya.

## G. KEAMANAN DAN AUDIT TRAIL

Wajib tersedia:
- Login aman.
- Manajemen sesi.
- Proteksi akses database.
- Validasi seluruh input.
- Backup otomatis.
- Pemulihan database.
- Riwayat aktivitas.
- Audit perubahan transaksi.
- Pembatasan akses pengguna.
- Perlindungan informasi rekening.

Data finansial tidak boleh dihapus permanen melalui tindakan biasa.

Koreksi transaksi harus menghasilkan jejak audit.

Jika transaksi lama diedit, sistem harus menghitung ulang seluruh transaksi berikutnya yang terdampak berdasarkan urutan kronologis.

## H. DESAIN UI/UX

Gunakan tampilan seperti aplikasi portfolio management profesional.

Karakter desain:
- Bersih.
- Modern.
- Minimalis.
- Elegan.
- Tidak terlalu ramai.
- Mudah dipahami.
- Responsif.

Gunakan sidebar navigasi:
1. Dashboard.
2. Transaksi.
3. Portofolio.
4. Right Issue.
5. Dividen.
6. Aksi Korporasi.
7. Arus Dana.
8. Transfer Saham.
9. Watchlist.
10. Rencana Trading.
11. Manajemen Risiko.
12. Simulasi.
13. Evaluasi.
14. Laporan.
15. Rekonsiliasi.
16. Pengaturan.

Gunakan warna:
- Hijau untuk keuntungan.
- Merah untuk kerugian.
- Biru untuk informasi.
- Kuning/oranye untuk peringatan.

Tabel harus memiliki:
- Sorting.
- Search.
- Pagination.
- Filter.
- Export.
- Detail transaksi.

Jangan menampilkan terlalu banyak informasi sekaligus. Gunakan ringkasan dan detail bertingkat.

## I. VALIDASI DAN PENGUJIAN

Sebelum aplikasi dinyatakan selesai, lakukan pengujian berikut.

**Pengujian transaksi saham**
- Beli saham.
- Beli bertahap.
- Average up.
- Average down.
- Jual sebagian.
- Jual seluruhnya.
- Penjualan melebihi kepemilikan harus ditolak.

**Pengujian multi-sekuritas**
- Membeli saham yang sama di dua broker.
- Menjual sebagian dari salah satu broker.
- Memastikan harga rata-rata setiap broker benar.
- Memastikan portofolio gabungan benar.

**Pengujian right issue**
- Menerima hak.
- Membeli HMETD.
- Menjual HMETD.
- Menebus HMETD.
- Menebus sebagian.
- Menjual sebagian dan menebus sebagian.
- Hak hangus.
- Menggunakan hasil jual HMETD untuk menebus.
- Menghitung harga rata-rata saham setelah penebusan.

**Pengujian lainnya**
- Dividen.
- Stock split.
- Reverse split.
- Saham bonus.
- Transfer saham.
- Setoran modal.
- Penarikan dana.
- Rekonsiliasi saldo.
- Perubahan fee broker.
- Edit transaksi historis.

Pastikan tidak ada perhitungan ganda, kehilangan modal, atau perubahan jumlah saham yang tidak dapat dijelaskan.

## J. MIGRASI DATA DARI EXCEL

Workbook Jurnal_Saham_IDX.xlsx menjadi sumber referensi utama.

Buat fitur import data dari Excel dengan pemetaan awal berikut. Pemetaan final wajib diverifikasi terhadap workbook asli sebelum implementasi.

| Sheet Excel | Modul Aplikasi |
|---|---|
| Transaksi | Transaksi saham |
| Transaksi RI | Transaksi HMETD |
| Dividen | Dividen |
| Arus Dana | Arus kas |
| Transfer Saham | Transfer saham |
| Aksi Korporasi | Corporate actions |
| Portofolio | Posisi saham awal |
| Watchlist | Watchlist |
| Riwayat | Snapshot portofolio |
| Rencana Trading | Trading plans |
| Evaluasi | Evaluasi transaksi |
| Pengaturan | Konfigurasi sistem |
| Right Issue | Data dan strategi HMETD |
| Posisi Dana | Rekonsiliasi dan saldo |

Ketentuan migrasi:
1. Jangan langsung memasukkan data tanpa validasi.
2. Tampilkan preview sebelum import.
3. Deteksi data ganda.
4. Deteksi kode saham yang tidak dikenal.
5. Deteksi transaksi tidak lengkap.
6. Tampilkan laporan kesalahan.
7. Izinkan pengguna memperbaiki data.
8. Simpan histori proses import.
9. Jangan mengubah file Excel asli.
10. Cocokkan hasil migrasi dengan saldo dan posisi akhir workbook.

Data contoh yang hanya digunakan sebagai simulasi harus dapat dibedakan dari transaksi nyata.

## K. TAHAP PEMBANGUNAN

Bangun aplikasi secara bertahap agar setiap bagian dapat diuji.

**Tahap 1 — Fondasi**
- Arsitektur aplikasi.
- Database.
- Login.
- Master sekuritas.
- Master saham.
- Pengaturan sistem.

**Tahap 2 — Transaksi**
- Pembelian.
- Penjualan.
- Fee.
- HPP.
- Average Cost.
- Realized P/L.
- Audit trail.

**Tahap 3 — Portofolio dan dana**
- Portofolio gabungan.
- Portofolio per sekuritas.
- Arus dana.
- Posisi dana.
- Rekonsiliasi.

**Tahap 4 — Right Issue**
- Registrasi HMETD.
- Penerimaan hak.
- Pembelian dan penjualan HMETD.
- Penebusan.
- Hak hangus.
- Kalkulator TERP.
- Enam strategi right issue.
- Kalender HMETD.

**Tahap 5 — Aksi korporasi dan dividen**
- Dividen.
- Stock split.
- Reverse split.
- Saham bonus.
- Transfer saham.

**Tahap 6 — Analisis dan strategi**
- Watchlist.
- Rencana trading.
- Ukuran posisi.
- Simulasi.
- Evaluasi trading.

**Tahap 7 — Dashboard dan laporan**
- Dashboard.
- Laporan periodik.
- Benchmark IHSG.
- Rekap pajak.
- Grafik perkembangan investasi.

**Tahap 8 — Migrasi dan finalisasi**
- Import Excel.
- Rekonsiliasi.
- Pengujian menyeluruh.
- Optimasi performa.
- Backup.
- Dokumentasi pengguna.
- Deployment.

Setiap tahap harus menghasilkan aplikasi yang berfungsi dan dapat diuji sebelum melanjutkan tahap berikutnya.

Jangan membangun seluruh modul sekaligus tanpa memastikan fondasi perhitungan dan database sudah benar.

## L. PRINSIP PENTING YANG TIDAK BOLEH DILANGGAR

1. Jangan membuat data transaksi fiktif sebagai data nyata.
2. Jangan mengarang harga saham.
3. Jangan mengarang informasi right issue.
4. Jangan menganggap semua sekuritas memiliki fee yang sama.
5. Jangan mencampur saldo antar-RDN.
6. Jangan menghitung top up sebagai keuntungan.
7. Jangan menghitung transfer saham sebagai jual-beli.
8. Jangan menghitung dividen dua kali.
9. Jangan menghilangkan modal hak HMETD dalam proses penebusan.
10. Jangan mengubah histori transaksi tanpa audit trail.
11. Jangan mengubah data aktual melalui simulasi.
12. Jangan menyatakan hasil strategi sebagai keuntungan yang pasti.
13. Jangan menganggap data harga tertunda sebagai data real-time.
14. Jangan membatasi jumlah transaksi dengan kapasitas tetap seperti workbook Excel.
15. Jangan menyelesaikan fitur hanya secara visual tanpa logika backend yang benar.

Jika ada informasi yang belum tersedia, gunakan konfigurasi yang dapat diubah dan tandai sebagai asumsi. Jangan membuat keputusan finansial sepihak.

## M. KRITERIA KEBERHASILAN

Aplikasi dianggap berhasil apabila:
- Seluruh transaksi dari beberapa sekuritas tercatat dengan benar.
- Portofolio per sekuritas dan gabungan menghasilkan angka yang konsisten.
- Harga rata-rata dan modal dihitung secara akurat.
- Right issue dapat dikelola dari penerimaan hak sampai penyelesaian.
- Enam strategi HMETD dapat dibandingkan.
- Transfer saham tidak mengubah total modal dan kepemilikan gabungan.
- Aksi korporasi memperbarui jumlah saham dan harga rata-rata dengan benar.
- Dividen masuk ke perhitungan aset satu kali.
- Saldo kas dapat direkonsiliasi.
- Laporan investasi dapat diekspor.
- Seluruh histori transaksi dapat ditelusuri.
- Aplikasi dapat digunakan dengan nyaman melalui komputer dan HP.
- Tidak terdapat kesalahan perhitungan pada skenario pengujian.

## N. INSTRUKSI AKHIR KEPADA AI DEVELOPER

Mulailah dengan menganalisis workbook Excel yang disediakan.

Setelah itu:
1. Buat dokumen Software Requirements Specification (SRS).
2. Buat diagram arsitektur aplikasi.
3. Buat Entity Relationship Diagram (ERD).
4. Buat rancangan database.
5. Buat daftar seluruh modul dan hubungan antarfitur.
6. Tetapkan formula perhitungan keuangan.
7. Buat rencana implementasi delapan tahap.
8. Mulai pembangunan dari Tahap 1.

Jangan langsung membuat antarmuka sebelum rancangan database dan aturan perhitungan disepakati.

Pada setiap tahap, berikan:
- Fitur yang dibangun.
- Struktur database yang dibuat.
- File dan komponen yang dihasilkan.
- Formula yang digunakan.
- Hasil pengujian.
- Daftar pekerjaan yang belum selesai.
- Petunjuk menjalankan aplikasi.

Jika menemukan kelemahan pada rancangan, jelaskan dan berikan solusi sebelum mengimplementasikannya.

**Prioritas tertinggi aplikasi ini adalah akurasi pencatatan modal, transaksi, portofolio, dan pengelolaan Right Issue. Tampilan yang bagus tidak boleh mengorbankan akurasi perhitungan keuangan.**

Bangun aplikasi yang benar-benar siap digunakan untuk mengelola investasi saham pribadi dalam jangka panjang, bukan sekadar prototype atau dashboard demonstrasi.
