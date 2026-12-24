# Purchasing Management System (Baraja Store)

Sistem purchasing terintegrasi yang terdiri dari **Web Dashboard (Next.js)** dan **Mobile Application (Flutter)** yang saling terintegrasi melalui satu backend **Modular Monolith (Node.js + Express + MongoDB)**.

Peta fitur, modul API, dan integrasi Baraja Coffee: [BARAJA_STORE_FEATURES_AND_COFFEE_INTEGRATION.md](./docs/BARAJA_STORE_FEATURES_AND_COFFEE_INTEGRATION.md).

---

## Aturan Pokok Arsitektur

1. **Mobile untuk Operasi Lapangan:**
   - Mobile mendukung marketlist, **Surat Jalan Digital/receiving**, inventori, waste, resep, konversi bahan, dan profil.
   - Tidak ada checklist pembelian di mobile.
2. **Invoice Berawal dari Marketlist yang Disetujui:**
   - Marketlist harus disetujui sebelum invoice dapat dibuat. Item dengan transaksi pembelian terverifikasi memakai kuantitas dan harga aktual pembelian; harga master produk atau snapshot Marketlist menjadi fallback.
   - Invoice dikelompokkan per supplier. Checklist penerimaan bukan sumber harga invoice.
3. **Approval Marketlist melalui Role Berwenang:**
   - Endpoint approval membatasi tindakan kepada role `admin`, `leader`, dan `management`; role `purchasing` mengajukan Marketlist.
   - Marketlist yang belum disetujui tidak dapat digunakan untuk proses receiving maupun generate invoice.
   - Pengajuan revisi mengubah status ke `revision`; penolakan final mengubah status ke `cancelled`.

---

## Struktur Monorepo

```text
purchasing-management/
├── apps/
│   ├── api/                     # Node.js + Express Backend (Modular Monolith)
│   │   ├── src/
│   │   │   ├── config/          # DB connection & Environment
│   │   │   ├── middleware/      # JWT Auth, RBAC, Validation, Error Handling
│   │   │   ├── modules/         # Modular domain modules
│   │   │   │   ├── auth/        # Login, refresh token, me
│   │   │   │   ├── users/       # User management & roles
│   │   │   │   ├── products/    # Master items, categories, units
│   │   │   │   ├── suppliers/   # Master suppliers
│   │   │   │   ├── marketlists/ # Marketlist CRUD, submit, versioning
│   │   │   │   ├── approvals/   # Admin approval & rejection
│   │   │   │   ├── receiving/   # Mobile Surat Jalan Digital & Receiving
│   │   │   │   ├── notes/       # Single note per Marketlist
│   │   │   │   ├── invoices/    # Invoice generator (snapshot) & PDF
│   │   │   │   ├── prices/      # Price monitoring & history
│   │   │   │   ├── purchases/   # Purchase records
│   │   │   │   ├── kpi/         # KPI calculation & admin evaluation
│   │   │   │   ├── dashboard/   # Executive summary & metrics
│   │   │   │   └── audit/       # Immutable Activity Logs
│   │   │   ├── utils/           # Number generators & standard responses
│   │   │   └── server.js
│   │   └── test/                # Automated 16 Acceptance Criteria suite
│   ├── web/                     # Next.js Web Dashboard
│   └── mobile/                  # Flutter Mobile App
├── packages/
│   ├── constants/               # Status enums, roles, and conditions
│   ├── validation/              # Zod schemas for input validation
│   └── shared-types/            # Shared TypeScript types
├── docker-compose.yml           # MongoDB Replica Set (rs0) for transactions
└── package.json                 # Monorepo workspace configuration
```

---

## Alur Sistem End-to-End

```text
Login & RBAC
    ↓
Master produk / supplier / lokasi
    ↓
Marketlist dibuat → diajukan → disetujui / diminta revisi / ditolak
    ↓ (disetujui)
Transaksi pembelian per supplier → kuantitas dan harga aktual
    ├──→ Invoice per supplier → accounting memverifikasi → ekspor PDF/Excel
    └──→ Receiving bertahap → progres/status Marketlist
              ├──→ Outbox integrasi → Baraja Coffee (jika dikonfigurasi)
              └──→ Waste / inventory / stock variance
    ↓
Cash flow, hutang, overhead, laporan keuangan, KPI, dashboard
```

### 1. Pengguna dan master data

1. `auth` mengautentikasi pengguna. API memeriksa token dan role pada route yang dilindungi.
2. Admin mengelola akun dan role melalui `users`. Menu web dapat difilter berdasarkan role, tetapi otorisasi final selalu dilakukan API melalui RBAC.
3. `products` menyediakan master produk, kategori, dan satuan; `suppliers` mengelola pemasok; `locations` menyimpan lokasi/gudang yang dipakai dalam marketlist, receiving, waste, dan integrasi.
4. `prices` menyimpan harga terbaru dan histori sebagai referensi pembelian dan evaluasi.

### 2. Marketlist dan approval

1. Purchasing/staff membuat Marketlist dari produk, jumlah yang diperlukan, supplier/harga bila tersedia, tanggal kebutuhan, lokasi, dan penanggung jawab. Status awalnya `draft`.
2. Marketlist diajukan dan berstatus `submitted`; aktivitas penting dicatat oleh `audit`.
3. Role `admin`, `leader`, atau `management` dapat menyetujui, menolak final, atau meminta revisi. Persetujuan menyimpan versi yang disetujui; permintaan revisi mengubah status ke `revision` agar dapat diperbaiki dan diajukan kembali.
4. `notes` menyimpan catatan Marketlist. API juga mendukung keputusan per item, termasuk alasan penolakan item.
5. Marketlist belum disetujui tidak dapat menjadi dasar receiving atau generate invoice. Penolakan final membatalkan Marketlist; revisi adalah jalur yang berbeda.

### 3. Pembelian, receiving, dan invoice

1. `purchases` mencatat transaksi aktual berdasarkan supplier, Marketlist (opsional untuk pembelian non-marketlist), item, kuantitas, harga, metode/sumber pembayaran, dan tempo bila ada. Transaksi terverifikasi digunakan sebagai sumber kuantitas dan harga aktual.
2. `receiving` mencatat barang datang melalui surat jalan digital. Item mencatat jumlah diterima, diterima baik, ditolak, kondisi, catatan, dan bukti; satu Marketlist dapat memiliki beberapa penerimaan bertahap.
3. Status item penerimaan dihitung sebagai `pending`, `complete`, `partial`, `over_received`, atau `rejected`. Progres kumulatif penerimaan memperbarui status Marketlist. Jika purchase tracking aktif, target penerimaan mengikuti jumlah pembelian terverifikasi.
4. Mobile menyimpan penerimaan offline dalam antrean lokal. Saat tersambung, payload dikirim dengan `client_request_id`; API menggunakan ID ini untuk mencegah penerimaan ganda.
5. `invoices` hanya dapat digenerate dari Marketlist pada status yang diizinkan setelah approval. Baris invoice dikelompokkan per supplier. Harga dan kuantitas pembelian terverifikasi digunakan bila tersedia; harga master produk atau snapshot Marketlist menjadi fallback. Invoice yang dibuat menyimpan snapshot item/harga tersendiri, dapat diekspor ke PDF/Excel, dan diverifikasi accounting.
6. Modul invoice juga menangani ringkasan/ekspor mingguan serta pencatatan/penggunaan kredit invoice. Perubahan data sumber tidak otomatis mengubah invoice yang sudah diverifikasi.

### 4. Stok, waste, dan integrasi Coffee

1. `inventory` menyajikan rekonsiliasi dari pembelian, penerimaan, invoice, waste, pembayaran, dan overhead. Stock opname merupakan pencatatan; jangan menganggap input tersebut otomatis mengubah saldo stok Coffee.
2. `waste` mencatat produk, lokasi, jumlah, waktu, dan alasan. Waste saat receiving dibedakan dari waste setelah receiving; hanya waste pasca-receiving dengan lokasi yang sesuai dikirim ke integrasi Coffee.
3. `integrations` mengirim event receiving dan waste melalui outbox. Worker aktif jika URL API Coffee dan shared secret tersedia; event tertunda dicoba ulang dengan backoff sampai batas percobaan.
4. Pemetaan produk dan konversi satuan menghubungkan produk pembelian Store dengan bahan Coffee. Faktor konversi harus mengikuti satuan yang disepakati; ID produk Store tidak sama dengan ID bahan Coffee.
5. Coffee tetap menjadi sumber ledger saldo stok operasional, resep/menu, gudang Coffee, serta posting penerimaan. Store mengirim data sumber dan merekam status/referensi sinkronisasi, bukan membuat ledger stok Coffee kedua.

### 5. Keuangan dan laporan

1. `cash-flow` menyajikan arus kas/bank, pembayaran hutang pembelian, rekonsiliasi pembayaran supplier, dan ekspor laporan.
2. `overheads` menyimpan biaya operasional, pembayaran, dan kewajiban biaya.
3. `finance` menyajikan laporan laba rugi dan laporan keuangan dari transaksi yang tersedia pada rentang tanggal. COGS/HPP penjualan dihitung dari jumlah produk POS yang terjual, resep Coffee (termasuk topping, add-on, dan bumbu campuran), serta rata-rata tertimbang harga pembelian bahan Store yang terverifikasi sampai akhir periode.
   - Data resep dan penjualan ditarik dari Coffee; biaya bahan bersumber dari pembelian Store. Pemetaan SKU/produk dan konversi satuan harus lengkap dan konsisten.
   - Jika ada menu tanpa resep, bahan tanpa pemetaan, satuan tidak cocok, atau belum ada pembelian terverifikasi, laporan menandai HPP parsial dan tidak menampilkan laba kotor/bersih sebagai nilai final.
   - Invoice pembelian tetap menjadi referensi akuisisi/persediaan, bukan pengganti COGS barang yang terjual.
4. `dashboard` dan `kpi` merangkum metrik lintas modul. Keakuratan laporan bergantung pada kelengkapan data pembelian, invoice, pembayaran, receiving, overhead, dan integrasi.
5. `external-pos` menyediakan route eksternal/legacy. Sebelum digunakan sebagai sumber laporan produksi, pastikan route, scope OAuth, kredensial, dan sumber datanya aktif pada deployment.

## Katalog Modul API

Semua route API yang dipasang berada di bawah `/api/v1`; health check ada di `/health`. `approvals` dan `audit` adalah modul pendukung yang logikanya dipanggil dari workflow domain terkait.

| Modul | Tanggung jawab dan alur data |
|---|---|
| `auth` | Login dan autentikasi pengguna untuk request API. |
| `users` | Administrasi akun dan role yang dipakai RBAC. |
| `products` | Master produk, kategori, dan satuan untuk Marketlist, pembelian, harga, waste, dan laporan. |
| `suppliers` | Master pemasok untuk transaksi, receiving, invoice, hutang, dan rekonsiliasi. |
| `locations` | Master lokasi untuk penugasan Marketlist, receiving, waste, dan pemetaan integrasi. |
| `marketlists` | Membuat, mengubah, mengajukan, merevisi, menyelesaikan, dan menyajikan agregat Marketlist. |
| `approvals` | Model catatan keputusan; aksi approval, penolakan, dan revisi dijalankan melalui route/service Marketlist. |
| `notes` | Catatan terkait Marketlist, terpisah dari item dan rekam keputusan approval. |
| `purchases` | Transaksi pembelian aktual, item, pembayaran/tempo, hutang, dan kredit supplier. |
| `receiving` | Surat jalan digital, penerimaan parsial, pemeriksaan kuantitas/kondisi, idempotency, dan progres Marketlist. |
| `invoices` | Generate tagihan per supplier, snapshot item/harga, verifikasi, kredit invoice, PDF, dan Excel. |
| `prices` | Harga produk terbaru dan histori untuk referensi serta evaluasi. |
| `inventory` | Rekonsiliasi pembelian-penerimaan-tagihan-waste, stock opname, dan analisis selisih stok. |
| `waste` | Pencatatan waste dan, bila memenuhi syarat, pengiriman event waste ke Coffee. |
| `integrations` | Autentikasi server-to-server, payload integrasi, event outbox, retry, dan status sinkronisasi receiving/waste. |
| `cash-flow` | Arus kas, pembayaran hutang, rekonsiliasi pembayaran/pembelian, dan ekspor PDF. |
| `overheads` | Biaya overhead, pembayaran, dan saldo kewajiban. |
| `finance` | Laba rugi, laporan keuangan, jurnal/sumber keuangan dan dukungan OAuth laporan. |
| `kpi` | Penghitungan dan penyajian indikator kinerja. |
| `dashboard` | Ringkasan metrik lintas modul untuk tampilan awal aplikasi. |
| `audit` | Jejak aktivitas untuk perubahan/keputusan penting; dipanggil oleh modul domain terkait. |
| `external-pos` | Endpoint OAuth/POS eksternal; status dan sumber data bergantung route yang dipasang pada API. |

### Aplikasi dan paket bersama

- **Web (`apps/web`)**: dashboard, Marketlist/approval, master data, transaksi, receiving, invoice, inventori, waste, resep/konversi, persediaan prep, arus kas, hutang, overhead, dan laporan keuangan.
- **Mobile (`apps/mobile`)**: Flutter untuk login/profil, Marketlist, penerimaan digital, inventori, waste, resep, konversi, dan antrean sinkronisasi offline.
- **API (`apps/api`)**: Express modular monolith, route `/api/v1`, MongoDB melalui Mongoose.
- **`packages/constants`**: nilai baku role dan status yang dipakai lintas aplikasi.
- **`packages/validation`**: skema validasi payload API.
- **`packages/shared-types`**: tipe bersama untuk kontrak antar aplikasi.

Untuk cakupan halaman web dan detail integrasi Coffee, lihat [peta fitur dan integrasi](./docs/BARAJA_STORE_FEATURES_AND_COFFEE_INTEGRATION.md).

---

## Panduan Menjalankan Sistem

### 1. Prasyarat
- Node.js >= 18
- Docker & Docker Compose (atau MongoDB Server lokal dengan replica set)
- Flutter SDK dan Android toolchain untuk menjalankan aplikasi mobile

### 2. Menjalankan MongoDB Replica Set
```bash
docker compose up -d
```

### 3. Setup Dependencies
```bash
npm install
```

### 4. Seed Master Data & Akun Testing
```bash
npm run seed --workspace=apps/api
```

Akun bawaan hasil seed:
- **Admin**: `admin@baraja.com` / `admin123`
- **Purchasing**: `purchasing@baraja.com` / `purchasing123`
- **Receiver**: `receiver@baraja.com` / `receiver123`
- **Accounting**: `accounting@baraja.com` / `accounting123`
- **Management**: `management@baraja.com` / `management123`

### 5. Menjalankan API Server
```bash
npm run dev:api
```
Health check: `http://localhost:5000/health`  
Base API: `http://localhost:5000/api/v1`

### 6. Menjalankan Web Dashboard (Next.js)
```bash
npm run dev:web
```
- Akses di browser: `http://localhost:3000`
- Fitur Laba Rugi OAuth 2.0: `http://localhost:3000/laba-rugi`

### 7. Menjalankan Mobile App Android (Flutter)
```bash
npm run dev:mobile
```
- Siapkan perangkat Android atau emulator yang terdeteksi Flutter sebelum menjalankan perintah.
- Di layar login tersedia tombol akses cepat atau masukkan:
  - **Email**: `receiver@baraja.com`
  - **Password**: `receiver123`
- Mendukung mode offline: jika koneksi internet di gudang terputus, data verifikasi tersimpan di antrean lokal dengan idempotent key `client_request_id` dan dapat disinkronkan saat terhubung kembali.

### 8. Menjalankan Automated Acceptance Test (16/16 Skenario)
```bash
npm run test:api
```

---

## Checklist Acceptance Testing (16/16 Lolos)

- [x] Purchasing dapat membuat Marketlist dengan beberapa item.
- [x] Purchasing dapat submit Marketlist kepada Admin.
- [x] Role `admin`, `leader`, dan `management` dapat menyetujui Marketlist.
- [x] Marketlist yang diminta revisi dapat diedit dan diajukan kembali; penolakan final membatalkan Marketlist.
- [x] Marketlist yang belum approved tidak dapat menghasilkan invoice.
- [x] Invoice memakai transaksi pembelian terverifikasi bila tersedia, dengan harga master/snapshot Marketlist sebagai fallback.
- [x] Satu Marketlist dengan beberapa supplier menghasilkan invoice terpisah.
- [x] Mobile hanya menampilkan Marketlist yang sudah disetujui dan ditugaskan.
- [x] Receiver dapat memeriksa barang dan menginput kuantitas aktual.
- [x] Satu Marketlist dapat memiliki beberapa penerimaan bertahap.
- [x] Sistem dapat mendeteksi barang kurang, lebih, dan rusak (`complete`, `partial`, `over_received`, `rejected`).
- [x] Satu Marketlist hanya memiliki satu notes aktif.
- [x] Perubahan notes dan approval tercatat di audit log (`ActivityLog`).
- [x] Invoice tidak berubah ketika master harga atau Marketlist berubah (`immutable snapshot`).
- [x] Marketlist tidak dapat ditutup jika masih ada penerimaan yang belum selesai.
- [x] Sinkronisasi offline tidak membuat penerimaan ganda (`client_request_id` idempotency).

