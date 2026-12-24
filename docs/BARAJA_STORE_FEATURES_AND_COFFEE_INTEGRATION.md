# Baraja Store: Fitur, Modul, dan Integrasi Baraja Coffee

Dokumen ini merangkum area fitur yang terlihat pada aplikasi dan modul API Baraja Store, beserta alur integrasinya dengan Baraja Coffee. Detail endpoint dapat berubah; untuk implementasi penerimaan di sisi Coffee, lihat dokumentasi integrasi Coffee yang dirujuk di bagian akhir.

## 1. Arsitektur

| Lapisan | Teknologi / tanggung jawab |
|---|---|
| Web | Next.js App Router; dashboard purchasing, inventori, keuangan, master data, dan administrasi |
| API | Node.js, Express, CommonJS, MongoDB/Mongoose; modular monolith di `apps/api/src/modules` |
| Mobile | Flutter; receiving, marketlist, stok/resep, konversi bahan, profil, dan mode offline |
| Shared packages | Konstanta peran/status, validasi Zod, dan tipe bersama |
| Integrasi | REST server-to-server, shared secret, OAuth untuk laporan Store, dan outbox untuk event penerimaan |

API internal menggunakan base path `/api/v1`. Autentikasi pengguna memakai bearer token dan RBAC. Rahasia integrasi hanya berada di backend/deployment secret, bukan di browser.

## 2. Modul API

| Modul | Fungsi utama |
|---|---|
| `auth`, `users` | Login, profil, pengelolaan akun dan peran |
| `products` | Master produk, kategori, satuan, status aktif |
| `suppliers`, `locations` | Master pemasok dan lokasi/gudang |
| `marketlists`, `approvals`, `notes` | Penyusunan, revisi, pengajuan, persetujuan, penolakan, dan catatan marketlist |
| `purchases` | Transaksi pembelian dan data item pembelian |
| `receiving` | Penerimaan barang bertahap, verifikasi kuantitas/kondisi, dan dokumen penerimaan |
| `invoices` | Tagihan per pemasok dari snapshot marketlist/pembelian dan ekspor dokumen |
| `inventory`, `waste` | Rekonsiliasi alur stok harian, stock opname, dan pencatatan waste |
| `integrations` | Sinkronisasi Coffee, pemetaan produk/resep, stok, waste, status receiving, dan outbox |
| `prices` | Harga terakhir dan histori harga |
| `finance` | Laba rugi, laporan keuangan, saldo awal, dan jurnal manual |
| `cash-flow`, `overheads` | Arus kas, pembayaran/kewajiban, dan biaya overhead |
| `kpi`, `dashboard` | Ringkasan operasional dan indikator kinerja |
| `external-pos` | OAuth legacy dan endpoint eksternal POS |

Endpoint utama dikelompokkan di bawah `/api/v1`: `auth`, `users`, `dashboard`, `products`, `suppliers`, `marketlists`, `receipts`/`receiving`, `invoices`, `purchases`, `overheads`, `prices`, `waste`, `inventory`, `integration`, `locations`, `kpi`, `finance`, `cash-flow`, dan `external-pos`.

## 3. Fitur Web

| Halaman | Cakupan |
|---|---|
| `/` | Dashboard |
| `/marketlists`, `/marketlists/create`, `/approvals`, `/marketlists/print` | Marketlist, submit, persetujuan, revisi, dan cetak |
| `/products`, `/users`, `/profile` | Master produk dan administrasi pengguna |
| `/transactions`, `/receiving`, `/invoices`, `/prices` | Pembelian, penerimaan, tagihan, serta harga |
| `/inventory` | Rekonsiliasi inventori harian, pilihan periode harian/mingguan/bulanan, kategori, impor/ekspor stock opname multi-sheet |
| `/prep-stock` | Produksi prep dari resep Coffee, approval/posting stok, QR per unit, dan cetak label |
| `/inventory/stock-variance` | Impor Excel multi-sheet/CSV, perhitungan selisih lintas pembelian-POS-SO-waste, pemetaan yang belum lengkap, validasi, dan PDF CONFIDENTIAL |
| `/conversions` | Pemetaan produk Store ke bahan Coffee, pembuatan bahan Coffee yang belum tersedia, dan konversi satuan |
| `/recipes` | Editor resep, bahan utama, topping/add-on opsional, pengelolaan bumbu campuran dan pemakaiannya di resep |
| `/waste` | Pencatatan dan sinkronisasi waste |
| `/laba-rugi`, `/financial-statements`, `/cash-flow`, `/cash-flow-report`, `/debt-planning`, `/overhead` | Laba rugi, neraca/laporan keuangan, arus kas, kewajiban, dan overhead |

Laporan laba rugi mengambil penjualan produk POS dan resep dari Baraja Coffee. HPP produk dihitung dari pemakaian bahan resep (termasuk topping, add-on, dan bumbu campuran yang valid) dikalikan harga beli rata-rata tertimbang dari transaksi pembelian Store yang terverifikasi sampai akhir periode. Relasi bahan Coffee ke produk Store harus memiliki SKU/pemetaan dan konversi satuan yang valid. Bila resep, pemetaan, satuan, atau harga beli tidak lengkap, HPP total, laba kotor, dan laba bersih ditandai belum lengkap—biaya yang diketahui tetap ditampilkan, tetapi tidak dipakai seolah-olah total penuh.

Invoice pembelian tetap ditampilkan sebagai rincian akuisisi/persediaan dan bukan lagi dipakai sebagai pengganti COGS barang terjual. Laporan keuangan memakai hasil HPP resep yang sama; pembelian terverifikasi tetap menjadi basis rekonsiliasi persediaan.

Ekspor invoice mingguan dapat mengalokasikan saldo kredit yang tersedia secara manual ke invoice terpilih. Potongan dibatasi oleh nilai invoice dan saldo kredit, dicatat pada ledger, ditampilkan di PDF invoice, dan tidak dapat diubah setelah diterbitkan; sisa kredit tetap tersedia untuk periode berikutnya.

## 4. Fitur Mobile Store

- Login dan profil.
- Beranda dan histori.
- Marketlist dan surat jalan digital/receiving.
- Inventori, stock opname, waste, resep, dan konversi bahan.
- Antrean offline receiving dengan idempotency key untuk mencegah pengiriman ganda.

## 5. Integrasi Baraja Store ↔ Baraja Coffee

### 5.1 Kepemilikan data

- Store adalah sumber data purchasing: produk pembelian, pemasok, marketlist, transaksi pembelian, penerimaan, dan tagihan.
- Coffee adalah sumber data operasional kedai: bahan inventori, saldo stok Coffee, gudang Coffee, resep/menu, konsumsi stok POS, serta stok menu terhitung.
- Kedua sistem menyimpan ID masing-masing. Relasi harus melalui pemetaan, bukan dengan menganggap ID antar-sistem sama.

### 5.2 Pemetaan bahan dan konversi satuan

Halaman `/conversions` menautkan produk pembelian Store ke bahan Baraja Coffee. Untuk bahan baru, pilih satuan stok/resep Coffee dan faktor konversinya sebelum membuat pemetaan; produk baru di Store tidak otomatis dibuat sebagai bahan Coffee dengan satuan yang belum dikonfirmasi. Resep hanya dapat memakai bahan yang sudah dipetakan, sehingga satuan resep selalu merujuk ke bahan dan satuan stok Coffee.

Jika bahan dengan SKU/nama cocok sudah ada di Coffee, sistem mencoba memetakannya bila konversi satuan umum (seperti kg↔g atau l↔ml) dapat dihitung. Untuk bahan kemasan atau satuan khusus, pilih/isi satuan target dan faktor secara manual. Contoh: `1 ikat pisang = 1.000 gram`; stok Coffee bertambah 1.000 gram untuk setiap ikat yang diterima, dan resep dapat memakai 250 gram. Stock opname Store dipisahkan dari saldo Coffee: nilai SO mingguan hanya dicatat sebagai record lokal dan tidak membuat pemetaan atau mengubah stok Coffee.

Makna faktor pemetaan: **jumlah satuan stok Coffee untuk satu satuan pembelian Store**.

Contoh: `1 Kilogram Store = 1.000 gram Coffee`, sehingga receiving `2 Kilogram` menambah `2.000 gram` stok. Faktor digunakan saat penerimaan. Stock opname mingguan tidak memakai faktor konversi untuk menyesuaikan stok; nilai yang diinput disimpan apa adanya untuk pencatatan.

Coffee menyimpan pemetaan aktif dan mencegah satu bahan Coffee dipetakan aktif ke beberapa produk Store. Produk yang sama tidak boleh ditautkan berulang dengan ID berbeda tanpa meninjau pemetaan yang ada.

### 5.3 Receiving dan status

1. Store menyimpan penerimaan dan membuat event outbox.
2. Store mengirim referensi pembelian terverifikasi, produk, pemasok, jumlah, satuan, dan data penerimaan ke Coffee.
3. Tim Coffee memetakan gudang, memverifikasi jumlah diterima/ditolak/waste, mengajukan approval, lalu pihak berwenang menyetujui dan mem-posting.
4. Posting Coffee memperbarui stok bahan dan ledger pergerakan stok secara transaksional.
5. Coffee mengirim status serta referensi pergerakan kembali ke Store.

Event penerimaan dibuat idempotent. Approval/posting memeriksa saldo pembelian tersisa dan pemetaan pemasok/produk; event gagal harus diperbaiki lalu dicoba ulang, bukan dihapus.

### 5.4 Waste, resep, dan stok

- Waste saat penerimaan dikirim bersama receiving; waste setelah receiving disinkronkan sebagai event tersendiri.
- Resep dan saldo stok Coffee tetap menjadi sumber perhitungan stok menu. Store menyediakan akses integrasi resep dan pencatatan stock opname lokal, bukan ledger stok Coffee kedua.
- Pengguna berwenang dapat membuat, mengubah, dan menghapus bumbu campuran dari halaman `/recipes`. Bumbu disimpan oleh Coffee dengan hasil batch dan bahan; resep menu hanya dapat memakai bumbu yang siap, dan takarannya harus memakai satuan hasil batch. HPP serta stok menu terkait dihitung ulang ketika bumbu berubah.
- Halaman `/prep-stock` memakai definisi prep, gudang, batch, stok, dan unit QR milik Coffee. Posting batch melalui worker Coffee mengurangi bahan input dan menambah produk output secara transaksional; Store tidak membuat saldo prep atau QR terpisah.
- Produksi tetap mengikuti status `DRAFT` → `PENDING_APPROVAL` → `APPROVED` → `POSTED`. QR hanya tersedia setelah stok berhasil diposting. Tombol cetak membuka dialog browser; printer stiker harus terpasang dan ukuran media dikonfigurasi pada driver printer (layout default 50 × 30 mm).
- Di admin web Coffee, scanner USB/Bluetooth mode keyboard dapat mengirim kode lewat kolom scan yang difokuskan. Aplikasi mobile Coffee tetap menyediakan scan kamera. Keduanya mengirim scan ke API prep Coffee untuk validasi dan pengurangan stok unit.
- Pemetaan resep menghubungkan produk/ bahan Store dengan ingredient Coffee; konversi resep dan konversi pembelian adalah parameter berbeda dan harus dibedakan.
- Rekonsiliasi selisih stok Store menerima Master Bahan, Master Resep/Konversi, Pembelian, POS, SO awal/akhir, dan Waste. Item tanpa mapping ditampilkan, tidak dihitung diam-diam. Harga outlier perlu dikonfirmasi sebelum PDF dapat diekspor.

### 5.5 Endpoint antar-server

Store memanggil endpoint Coffee berikut melalui base URL integrasi:

| Method | Path Coffee | Tujuan |
|---|---|---|
| `GET` | `/api/integration/store/inventory` | Bahan, gudang, stok, dan menu |
| `GET` | `/api/integration/store/recipes` | Resep, bahan, dan menu |
| `POST`, `PUT`, `DELETE` | `/api/integration/store/recipe-mixes`, `/recipe-mixes/:mixId` | Kelola bumbu campuran Coffee dan hasil batch |
| `PUT` | `/api/integration/store/product-mappings` | Simpan atau lepas pemetaan produk |
| `POST` | `/api/integration/store/ingredients/sync-store-product` | Buat/petakan bahan Coffee dari produk Store |
| `POST`, `PUT` | `/api/integration/store/recipes`, `/api/integration/store/recipes/:recipeId` | Buat/perbarui resep terintegrasi |
| `PUT` | `/api/integration/store/ingredients/:productId/stock` | Penyesuaian stok Coffee |
| `GET` | `/api/integration/store/prep/workspace`, `/prep/definitions`, `/prep/batches` | Daftar outlet/gudang, resep prep, dan riwayat batch |
| `POST` | `/api/integration/store/prep/batches`, `/batches/:batchId/submit` | Membuat dan mengajukan batch produksi |
| `POST` | `/api/integration/store/prep/batches/:batchId/decision`, `/post` | Approval dan antrean posting stok |
| `GET` | `/api/integration/store/prep/batches/:batchId/labels` | Mengambil token QR unit setelah batch diposting |
| `POST` | `/api/integration/receivings`, `/api/integration/wastes` | Penerimaan dan waste dari Store |

Coffee mengambil payload penerimaan dari Store melalui `GET /api/v1/integration/goods-receipts/:id`, lalu mengirim callback ke `POST /api/v1/integration/receiving-status`.

### 5.6 Konfigurasi dan keamanan

Atur URL layanan dan shared secret di secret manager/deployment environment:

- Store: `BARAJA_AMPHITHEATER_API_URL`, `BARAJA_STORE_INTEGRATION_SECRET`.
- Coffee: `BARAJA_STORE_API_URL`, `BARAJA_STORE_INTEGRATION_SECRET`.
- Coffee memerlukan `PREP_QR_SECRET` minimal 32 karakter, Redis/BullMQ, dan MongoDB yang mendukung transaksi. Jalur produksi prep di Store dibatasi ke role admin dan management; backend Store meneruskan ID pengguna Store untuk jejak audit lintas sistem.
- Cetak label berjalan melalui dialog print browser ke printer stiker yang terpasang pada perangkat operator; koneksi langsung USB/Bluetooth di browser tidak digunakan.

Gunakan secret yang sama dan kuat hanya untuk server-to-server. Jangan menaruh nilai secret di dokumentasi, repository, atau browser. Untuk detail payload receiving, idempotency, callback, retry, dan operasi pemulihan, lihat [dokumentasi receiving integration Coffee](../../baraja-coffe/docs/receiving-integration/integration-api.md) jika kedua repository berada berdampingan; salinan resminya tersedia di repository Baraja Coffee.

## 6. OAuth laporan POS: status implementasi

Coffee juga mengekspos endpoint OAuth `/api/store/*` untuk laporan penjualan yang dihitung dari transaksi Coffee. Nama dokumentasi Coffee `BARAJA_STORE_OAUTH.md` perlu dibaca bersama implementasi aktif; endpoint tersebut bukan bukti bahwa Coffee sedang menarik laporan transaksi Store.

Pada kode Store saat dokumentasi ini ditulis, route yang dipasang oleh `app.js` adalah implementasi legacy `/api/v1/token` dan `/api/v1/external-pos/sales`; endpoint penjualan tersebut mengembalikan data contoh statis. Implementasi scoped Store `/store/oauth/token`, `/store/revenue`, `/store/sales-income`, dan `/store/product-sales` berada di file route terpisah yang tidak dipasang pada `app.js`.

Karena itu, jangan menganggap OAuth laporan Store sudah menyajikan transaksi produksi sebelum route aktif, data sumber, kredensial, dan scope diverifikasi. Ini berbeda dari integrasi receiving/inventory berbagi secret yang dijelaskan di atas.

## 7. Validasi fitur terkait

- Tes unit rekonsiliasi dan fixture penerimaan November: `apps/api/test/stock-variance.test.js`.
- Tes konversi impor stock opname: `apps/api/test/stock-opname-conversion.test.js`.
- Build Web: `npm run build --workspace=apps/web`.

Angka penerimaan rekonsiliasi yang ditulis pada tes berasal dari fixture sintetis; verifikasi workbook operasional memerlukan file sumber yang sebenarnya.
