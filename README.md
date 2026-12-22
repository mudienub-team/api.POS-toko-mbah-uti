# API - POS Ritel Toko Mbah Uti Setro

## Tech Stack

- **Runtime:** Node.js
- **Framework:** Express.js
- **ORM:** Prisma
- **Database:** PostgreSQL (Supabase)
- **Environment:** dotenv
- **Code Quality:** ESLint
- **Testing:** Vitest + Supertest
- **Validasi & Dokumentasi API:** Zod + OpenAPI 3.1 (Swagger UI)

## Project Structure

Arsitektur **feature-based dengan layer di dalamnya**: setiap fitur punya folder
sendiri di `src/modules/<fitur>/`, dan di dalamnya kode dipisah per layer. Kode yang
dipakai lintas fitur ada di `src/shared/` (juga dipisah per layer). Saat ini ada modul
`auth` dan `audit`.

```text
backend/
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── src/
│   ├── config/               # env (zod), config terpusat, koneksi Prisma
│   ├── modules/
│   │   ├── audit/            # service audit trail (append-only), tanpa router
│   │   │   ├── index.ts      # API publik: recordAudit, AuditAction, auditReasonSchema
│   │   │   ├── constants/    # audit-actions.ts (enum AuditAction)
│   │   │   ├── schemas/      # audit.schema.ts (validasi alasan)
│   │   │   ├── services/     # audit.service.ts (recordAudit)
│   │   │   └── utils/        # serialize.ts (JSON + redaksi kredensial)
│   │   └── auth/             # satu folder = satu fitur
│   │       ├── index.ts      # API publik modul (authRoutes, authenticate, skema)
│   │       ├── routes/       # auth.routes.ts
│   │       ├── controllers/  # auth.controller.ts
│   │       ├── services/     # auth.service.ts, session.service.ts
│   │       ├── schemas/      # auth.schema.ts (zod: request & response)
│   │       ├── middlewares/  # authenticate.ts (JWT + cek sesi)
│   │       ├── constants/    # auth-errors.ts, session.ts (enum SessionStatus)
│   │       ├── utils/        # jwt.ts
│   │       ├── seeds/        # users.seed.ts
│   │       └── types/        # express.d.ts (tipe req.user)
│   ├── shared/               # dipakai lintas fitur
│   │   ├── constants/        # roles.ts, permissions.ts (ACCESS_MATRIX)
│   │   ├── middlewares/      # authorize, validate, error-handler
│   │   ├── schemas/          # common.schema.ts (envelope response)
│   │   └── utils/            # app-error, response, logger, password
│   ├── routes/index.ts       # mendaftarkan router tiap modul
│   ├── docs/                 # OpenAPI + Swagger UI
│   ├── app.ts
│   └── server.ts
├── tests/                    # mengikuti struktur src/
│   ├── modules/auth/         # test integrasi endpoint (login, logout, session)
│   │   ├── utils/            # jwt.test.ts
│   │   └── seeds/            # users.seed.test.ts
│   ├── shared/
│   ├── config/
│   ├── app.test.ts
│   └── setup.ts
├── .env.example
├── vitest.config.ts
└── package.json
```

Menambah fitur baru (mis. `products`): buat `src/modules/products/` dengan layer yang
dibutuhkan (`routes/`, `controllers/`, `services/`, `schemas/`, ...) dan `index.ts`, lalu
daftarkan router-nya di `src/routes/index.ts`. Alur satu arah: route → controller →
service. Modul lain hanya boleh mengimpor dari `index.ts` modul tersebut (mis.
`@/modules/auth/index.js`), bukan dari file internalnya. Kode yang dipakai dua fitur atau
lebih dipindah ke `src/shared/`.

## Development Guidelines

- Pisahkan routing, controller, dan business logic.
- Gunakan environment variables untuk konfigurasi sensitif.
- Gunakan Prisma untuk interaksi database.
- Terapkan validasi request pada endpoint API.
- Jalankan ESLint sebelum melakukan commit.
- Gunakan format commit yang konsisten.

## Setup

1. Salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL` PostgreSQL/Supabase Anda.
2. Tambahkan model pada `prisma/schema.prisma`.
3. Buat migrasi awal: `npm run prisma:migrate -- --name init`.
4. Jalankan API dalam mode development: `npm run dev`.

Server akan berhenti dengan pesan error jika `DATABASE_URL` kosong/tidak valid atau database tidak dapat dijangkau. Cek status lewat `GET /api/health`.

Test: `npm test` (sekali jalan), `npm run test:watch`, `npm run test:coverage`. Test tidak memakai database sungguhan.

Perintah yang tersedia: `npm run typecheck`, `npm run build`, `npm start`, dan `npm run prisma:generate`.

## Authentication

Login memakai JWT (HS256) dan password di-hash dengan bcrypt. Tambahkan `JWT_SECRET` (min. 32 karakter) ke `.env`, lihat `.env.example`.

Semua response memakai format:

```json
{ "message": "string", "data": {} }
```

Error memakai format yang sama dengan `data: null` (untuk validasi, `data.errors` berisi daftar `{ field, message }`).

| Method | Path               | Auth   | Keterangan                                   |
| ------ | ------------------ | ------ | -------------------------------------------- |
| POST   | `/api/auth/login`  | -      | Body: `{ "username", "password" }`           |
| POST   | `/api/auth/logout` | Bearer | Mengakhiri sesi dari token yang dipakai saja |
| GET    | `/api/auth/me`     | Bearer | User dan sesi saat ini                       |

### Sesi (hybrid JWT + tabel `user_session`)

- Setiap login membuat 1 baris `user_session` baru dan JWT berisi `sub` (user id) dan `sid` (session id). Satu user boleh punya banyak sesi aktif sekaligus (beberapa perangkat), kecuali role `kasir` (lihat di bawah).
- Setiap request terproteksi memverifikasi tanda tangan JWT **dan** memeriksa sesi di database: status `active`, belum berakhir, belum idle lebih dari `SESSION_IDLE_TIMEOUT_MINUTES`, dan akun masih `active`. Username dan role dibaca dari database, jadi perubahan role langsung berlaku.
- `last_activity_at` diperbarui paling sering 1x per menit per sesi.
- **Single session untuk kasir**: akun dengan role `kasir` hanya boleh punya satu sesi aktif. Login kedua saat sesi pertama masih aktif ditolak dengan `409 Conflict` dan `data.code = "SESSION_ALREADY_ACTIVE"` beserta `data.activeSession` (`sessionId`, `startedAt`, `lastActivityAt`, `expiresAt`). Role `admin` dan `owner` tidak dibatasi.
- Penguncian memakai kolom `user_session.locked_user_id` (UNIQUE, NULL untuk sesi tanpa lock), sehingga database sendiri yang menolak dua login kasir yang terjadi bersamaan.
- Lock dilepas otomatis (`locked_user_id = NULL`) saat logout, saat sesi idle melewati `SESSION_IDLE_TIMEOUT_MINUTES`, dan saat JWT kedaluwarsa. Sesi basi yang belum sempat dibersihkan tidak memblokir login: sesi itu ditandai `expired` lebih dulu saat kasir mencoba login lagi.
- Contoh `409`:

```json
{
  "message": "This account is already logged in on another device",
  "data": {
    "code": "SESSION_ALREADY_ACTIVE",
    "activeSession": {
      "sessionId": "5",
      "startedAt": "2026-11-30T03:10:00.000Z",
      "lastActivityAt": "2026-11-30T03:28:00.000Z",
      "expiresAt": "2026-11-30T03:58:00.000Z"
    }
  }
}
```
- Logout hanya mengakhiri sesi tersebut (`session_status = ended`, `ended_at` terisi); sesi di perangkat lain tidak terpengaruh. Sesi yang idle terlalu lama ditandai `expired`.
- Nilai `session_status` didefinisikan sebagai enum di `src/modules/auth/constants/session.ts`.

Contoh sukses login (`200`):

```json
{
  "message": "Login successful",
  "data": {
    "token": "<jwt>",
    "tokenType": "Bearer",
    "expiresIn": "1d",
    "user": { "userId": "1", "username": "admin", "identityData": "Admin Toko", "role": "admin" }
  }
}
```

### Seed user development

Role didefinisikan sebagai enum di aplikasi (`src/shared/constants/roles.ts`): `kasir`, `admin`, `owner`. Seed membuat 1 user per role (username = nama role, password default `password123`, bisa diubah lewat `SEED_PASSWORD`):

```bash
npm run prisma:seed
```

Aman dijalankan berulang (upsert) dan menolak berjalan jika `NODE_ENV=production`.

## Manajemen Pengguna

Hanya role **owner** dan **admin** yang boleh mengakses endpoint ini (kasir mendapat 403). Izinnya ada di `ACCESS_MATRIX` (`users:list`, `users:create`, `users:update`, `users:update-status`).

| Method | Path         | Keterangan                                                                 |
| ------ | ------------ | -------------------------------------------------------------------------- |
| GET    | `/api/users` | Daftar pengguna. Query: `page`, `limit` (maks 100), `role`, `search`.      |
| POST   | `/api/users` | Tambah pengguna: `username`, `identityData`, `password`, `role` (`kasir`/`admin`/`owner`). |
| PATCH  | `/api/users/:userId` | Ubah data dan/atau role: `username`, `identityData`, `role`, plus `reason` opsional untuk audit. |
| PATCH  | `/api/users/:userId/status` | Aktifkan/nonaktifkan akun (soft disable): `status` (`active`/`inactive`), plus `reason` opsional. |

- Username harus unik (409 jika sudah dipakai, termasuk saat dua request balapan).
- Password minimal 8 karakter, maksimal 72 byte, disimpan sebagai hash bcrypt. Hash tidak pernah muncul di response maupun audit log.
- Setiap pembuatan user dicatat ke audit trail dengan aksi `user.create` di transaksi yang sama dengan pembuatan akunnya: jika audit gagal, akun tidak jadi dibuat.

### Ubah data dan role (`PATCH /api/users/:userId`)

Update parsial: kirim hanya field yang ingin diubah, minimal satu dari `username`, `identityData`, `role`.

```json
{ "role": "admin", "identityData": "Budi Santoso", "reason": "Dipromosikan jadi admin" }
```

```json
{
  "message": "User updated",
  "data": {
    "user": { "userId": "21", "username": "budi", "identityData": "Budi Santoso", "role": "admin", "accountStatus": "active" },
    "changedFields": ["role"]
  }
}
```

Validasi:

- Field di luar daftar di atas (`password`, `passwordHash`, `accountStatus`, `userId`, salah ketik, dst.) ditolak **400**, tidak diabaikan diam-diam. Aturan `username`, `identityData`, dan `role` sama dengan `POST /api/users`.
- `userId` di path harus bilangan bulat positif (400 jika tidak). User tidak ada: **404**.
- `username` yang dipakai user lain: **409**.
- Mengirim nilai yang sama dengan nilai saat ini bukan perubahan: respons 200 dengan `changedFields: []` dan pesan `No changes`; tidak ada tulis ke database dan tidak ada catatan audit.

Aturan role (di atas izin owner/admin), semuanya **403**:

- Hanya owner yang boleh mengubah akun owner atau memberi role owner. Admin tidak bisa mengangkat dirinya atau orang lain menjadi owner.
- Tidak ada yang boleh mengubah role-nya sendiri. Mengubah `username`/`identityData` sendiri tetap boleh.

Audit trail (transaksi yang sama dengan update; jika audit gagal, perubahan dibatalkan):

| Perubahan                  | `action_type`      | `before_value` / `after_value`                          |
| -------------------------- | ------------------ | ------------------------------------------------------- |
| `role`                     | `user.role_change` | `{"userId":"21","role":"kasir"}` / `{"userId":"21","role":"admin"}` |
| `username`, `identityData` | `user.update`      | `{"userId":"21", ...nilai lama}` / `{"userId":"21", ...nilai baru}` |

Satu request yang mengubah data dan role sekaligus menghasilkan dua catatan, masing-masing hanya berisi field miliknya. `reason` (maks 500 karakter) disimpan di kedua catatan. Karena `audit_log` tidak punya kolom target, `userId` akun yang diubah selalu ada di dalam `before_value`/`after_value`.

Konkurensi: `UPDATE` hanya berhasil jika nilai akun masih sama dengan yang dibaca di awal (compare-and-swap). Jika request lain mengubah akun yang sama di antaranya, hasilnya **409** `User was changed by another request, please retry`, sehingga nilai "sebelum" di audit selalu sesuai kondisi sebenarnya.

Role baru berlaku pada request berikutnya, karena `authenticate` membaca role dari database di setiap request.

### Nonaktifkan / aktifkan akun (`PATCH /api/users/:userId/status`)

Soft disable: record `user_account` tidak dihapus, hanya `account_status` yang berubah, sehingga audit log dan riwayat sesi tetap menunjuk ke user yang nyata.

```json
{ "status": "inactive", "reason": "Karyawan resign" }
```

```json
{
  "message": "User deactivated",
  "data": {
    "user": { "userId": "21", "username": "budi", "identityData": "Budi Santoso", "role": "kasir", "accountStatus": "inactive" },
    "changed": true,
    "revokedSessions": 1
  }
}
```

- `status` wajib dan hanya boleh `active` atau `inactive`; `reason` opsional (maks 500 karakter). Field lain ditolak **400**. User tidak ada: **404**.
- **Sesi otomatis diinvalidasi.** Saat dinonaktifkan, semua sesi `active` milik akun itu ditandai `revoked` (`ended_at` terisi) dan `locked_user_id` dikosongkan. Token yang masih beredar langsung ditolak **401**, dan login ditolak **403** (`Account is not active`) sampai akun diaktifkan lagi. Mengaktifkan kembali **tidak** menghidupkan sesi lama: user harus login ulang. `revokedSessions` di response berisi jumlah sesi yang diakhiri.
- **Audit trail.** Satu catatan `user.status_change` per perubahan, di transaksi yang sama dengan perubahan status dan penutupan sesi (jika salah satu gagal, semuanya dibatalkan):

| `action_type`        | `before_value`                                  | `after_value`                                                          |
| -------------------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| `user.status_change` | `{"userId":"21","accountStatus":"active"}`      | `{"userId":"21","accountStatus":"inactive","revokedSessions":1}` (`revokedSessions` hanya saat dinonaktifkan) |

- Mengirim status yang sama dengan saat ini bukan perubahan: **200**, `changed: false`, pesan `No changes`, tanpa tulis database dan tanpa audit.
- Aturan tambahan (di atas izin owner/admin), semuanya **403**: tidak boleh mengubah status akun sendiri (mencegah mengunci diri), dan hanya owner yang boleh mengubah akun owner.
- Konkurensi: `UPDATE` adalah compare-and-swap pada status yang dibaca; jika request lain mengubahnya lebih dulu, hasilnya **409**.
- Tidak ada migrasi: `account_status` dan `session_status` adalah kolom string biasa.

## Master Produk, Varian, dan Persetujuan Harga

| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/products`, `/api/products/:productId` | semua (kasir: hanya yang aktif, tanpa harga beli dan supplier) |
| POST | `/api/products`, `/api/products/:productId/variants` | admin |
| PUT, PATCH | `/api/products/:productId` | admin |
| PATCH | `/api/products/:productId/variants/:variantId` | admin (tanpa `sellingPrice`) |
| PATCH | `.../status` (produk atau varian) | admin |
| GET | `/api/price-change-requests` | owner, admin |
| POST | `/api/price-change-requests` | admin (`variantId`, `sellingPrice`, `reason`), respons 202 |
| PATCH | `/api/price-change-requests/:requestId/approve` | owner |
| PATCH | `/api/price-change-requests/:requestId/reject` | owner (`rejectionReason` wajib) |

- Query daftar produk: `search`, `categoryId`, `brandId`, `status`, `page`, `limit`.
- Tidak ada hapus permanen (`DELETE` selalu 403).
- Nonaktif hanya mengubah status; baris dan relasinya tetap ada. Query penjualan/kasir wajib memakai `SELLABLE_PRODUCT_WHERE` atau `SELLABLE_VARIANT_WHERE` dari `@/modules/products/index.js`; query riwayat transaksi tidak boleh memakainya.
- Hanya boleh satu pengajuan `PENDING` per varian (409).
- Setiap perubahan dicatat ke `audit_log` dalam transaksi yang sama.
- `categoryId`, `brandId`, dan `supplierId` harus sudah ada di database.

## Barcode Varian

| Method | Path | Role |
| --- | --- | --- |
| GET | `/api/products/barcode/:barcodeValue` | semua (scan) |
| GET | `/api/products/:productId/variants/:variantId/barcodes` | semua |
| POST | `/api/products/:productId/variants/:variantId/barcodes` | admin |
| PUT, PATCH | `.../barcodes/:barcodeId` | admin |

- Body: `barcodeValue` (maks. 64 karakter ASCII tanpa spasi), `barcodeSource` dan `reason` opsional.
- Barcode unik lintas produk/varian (unique index); duplikat ditolak 409. Satu varian boleh punya beberapa barcode.
- Pencocokan persis (huruf besar/kecil dibedakan). Encode nilai di URL (`encodeURIComponent`).
- Kasir hanya menemukan varian dan produk aktif, tanpa harga beli dan supplier.
- Tidak ada hapus permanen (`DELETE` selalu 403). Perubahan dicatat ke `audit_log`.

## Master Kategori dan Merek

| Method | Endpoint | Role |
| --- | --- | --- |
| GET | `/api/categories`, `/api/categories/:id` (`brands` sama) | semua |
| POST | `/api/categories`, `/api/brands` | admin |
| PUT / PATCH | `/api/categories/:id`, `/api/brands/:id` | admin |

- Body: `categoryName` atau `brandName` (maks 100 karakter); saat mengubah boleh menyertakan `reason`.
- Nama unik tanpa membedakan huruf besar/kecil dan spasi berlebih (409), dijaga unique index.
- Jalankan `npm run prisma:deploy`. Migrasi gagal jika sudah ada nama ganda di database.
- Tidak ada hapus permanen (`DELETE` selalu 403).

## Master Data Supplier

| Method | Endpoint | Role |
| --- | --- | --- |
| GET | `/api/suppliers`, `/api/suppliers/:supplierId` | owner, admin |
| POST | `/api/suppliers` | admin |
| PUT / PATCH | `/api/suppliers/:supplierId` | admin |
| PATCH | `/api/suppliers/:supplierId/status` | admin |

- Wajib saat tambah: `supplierName`, `supplierType`, `contact`, `phone`, `address`.
- Opsional: `deliveryTime`, `returnPolicy` (ketentuan), dan `products` berisi `{ variantId, supplierPrice }`.
- `PUT` wajib mengirim semua atribut; `PATCH` cukup yang diubah, termasuk `status` (`active`/`inactive`).
- `products` mengganti seluruh daftar produk dipasok. Varian yang menjadikan supplier ini sebagai supplier utama tidak bisa dihapus (409); ganti dulu lewat endpoint varian.
- Mengubah `supplierPrice` tidak mengubah `purchasePrice` varian.
- Query daftar: `search` (nama, kontak, telepon), `supplierType`, `status`, `variantId`, `page`, `limit`.
- Nonaktifkan: `PATCH .../status` dengan `{ "status": "inactive", "reason": "..." }` (`reason` opsional). Kirim `active` untuk mengaktifkan lagi.
- Daftar pilihan supplier wajib memakai `GET /api/suppliers?status=active`; tanpa `status`, supplier nonaktif tetap ikut tampil.
- Nonaktif tidak menghapus supplier maupun relasi produknya. Supplier nonaktif tidak bisa dipilih sebagai supplier utama baru.
- Tidak ada hapus permanen (`DELETE` selalu 403).
- Audit: `supplier.create`, `supplier.update`, `supplier.status_change`, dalam transaksi yang sama dengan perubahannya.

## Audit Trail (Append-Only)

Setiap perubahan penting dicatat ke tabel `audit_log` lewat satu pintu: `recordAudit()` dari `@/modules/audit/index.js`.

| Kolom            | Isi                                                                 |
| ---------------- | ------------------------------------------------------------------- |
| `event_time`     | Waktu kejadian (UTC, diisi aplikasi)                                |
| `actor_user_id`  | Pelaku (FK ke `user_account`)                                       |
| `action_type`    | Jenis tindakan, nilainya dari enum `AuditAction`                    |
| `before_value`   | Snapshot sebelum perubahan (JSON text, `NULL` jika tidak ada)       |
| `after_value`    | Snapshot sesudah perubahan (JSON text, `NULL` jika tidak ada)       |
| `reason`         | Alasan perubahan (opsional, maks. 500 karakter)                     |

Contoh pemakaian dari modul mana pun. Teruskan `tx` agar catatan audit ikut commit/rollback bersama perubahan datanya:

```ts
import { prisma } from "@/config/database.js";
import { AuditAction, recordAudit } from "@/modules/audit/index.js";

await prisma.$transaction(async (tx) => {
  const updated = await tx.productVariant.update({ where, data });
  await recordAudit(
    {
      actorUserId: req.user!.userId,
      action: AuditAction.PRICE_CHANGE,
      before: { sellingPrice: current.sellingPrice },
      after: { sellingPrice: updated.sellingPrice },
      reason: body.reason,
    },
    tx,
  );
});
```

- Jenis tindakan baru ditambahkan di `src/modules/audit/constants/audit-actions.ts`.
- BigInt, Date, dan Decimal otomatis diubah ke string. Key yang mengandung `password`, `secret`, atau `token` diganti `[REDACTED]`, sehingga kredensial tidak pernah masuk ke log.
- Kegagalan menulis audit **tidak ditelan**: operasi yang diaudit ikut gagal, supaya tidak ada perubahan tanpa jejak.
- Validasi alasan dari user di request schema dapat memakai `auditReasonSchema`.

### Proteksi append-only

Log hanya boleh ditambah, tidak boleh diubah atau dihapus:

1. **Database**: migrasi `20261130010000_audit_log_append_only` memasang trigger yang menolak `UPDATE`, `DELETE` (termasuk cascade dari tabel lain), dan `TRUNCATE` pada `audit_log` untuk semua client (Prisma, SQL mentah, psql). Error-nya `P0001: audit_log is append-only: <operasi> is not allowed`. Karena itu user yang sudah punya log tidak bisa dihapus atau diubah id-nya.
2. **Aplikasi**: tidak ada endpoint edit/hapus (modul audit tidak punya router) dan service hanya menyediakan `recordAudit` (insert). Test `tests/modules/audit/append-only.test.ts` menggagalkan build jika ada kode yang memanggil `auditLog.update/delete/upsert`, SQL mentah yang mengubah `audit_log`, atau migrasi yang menghapus trigger.

Batasan: pemilik tabel/superuser database masih bisa menjalankan `DROP TRIGGER`. Untuk proteksi penuh di produksi, pakai role database terpisah untuk aplikasi yang tidak memiliki tabel dan tidak diberi hak `UPDATE`/`DELETE`/`TRUNCATE` pada `audit_log`.

## Dokumentasi API (Swagger)

- Swagger UI: `GET /api/docs`
- Spec OpenAPI (JSON): `GET /api/docs.json`

Spec dibangun dari skema zod (`z.toJSONSchema`), jadi request body di dokumentasi selalu sama dengan yang divalidasi `validateBody`. Aktif secara default kecuali `NODE_ENV=production`; paksa lewat `DOCS_ENABLED=true|false`.

Menambah endpoint baru: buat skema zod (request dan data response) di modul terkait (mis. `src/modules/<fitur>/<fitur>.schema.ts`), lalu daftarkan path-nya di `src/docs/openapi.ts`. Untuk endpoint terproteksi, tambahkan `security: bearerSecurity`.

## Git Workflow & Commit Convention

### Branch Naming

Gunakan format berikut untuk penamaan branch:

```text
<type>/<issue-number>-<description>
```

Contoh:

```text
feature/2-login
fix/8-invalid-user-id
chore/10-update-dependencies
```

Jenis branch:

| Type       | Description                    |
| ---------- | ------------------------------ |
| `feature`  | Pengembangan fitur baru        |
| `fix`      | Perbaikan bug                  |
| `hotfix`   | Perbaikan bug mendesak         |
| `refactor` | Refactoring kode               |
| `chore`    | Konfigurasi dan maintenance    |
| `docs`     | Perubahan dokumentasi          |
| `test`     | Penambahan atau perbaikan test |

### Commit Message

Gunakan format Conventional Commits dengan menyertakan nomor issue:

```text
<type>: <description> (#<issue-number>)
```

Contoh:

```bash
git commit -m "feat: add login endpoint (#2)"
git commit -m "fix: handle invalid user id (#8)"
git commit -m "chore: update dependencies (#10)"
git commit -m "docs: update API documentation (#12)"
```

Ketentuan:

- Gunakan huruf kecil untuk type.
- Gunakan deskripsi singkat dan jelas.
- Gunakan bahasa Inggris secara konsisten.
- Selalu sertakan nomor issue yang relevan.
- Satu commit sebaiknya merepresentasikan satu perubahan logis.

### Merge Commit

Jika melakukan merge branch secara lokal, sertakan nomor issue pada pesan merge.

Format:

```text
merge: <description> (#<issue-number>)
```

Contoh:

```bash
git merge feature/2-login --no-ff -m "merge: add login feature (#2)"
git merge fix/8-invalid-user-id --no-ff -m "merge: fix invalid user id (#8)"
```

Gunakan `--no-ff` jika ingin mempertahankan riwayat merge sebagai merge commit.

### Pull Request

- Buat Pull Request dari feature branch menuju branch `dev`.
- Hubungkan Pull Request dengan issue terkait.
- Gunakan `Closes #<issue-number>` pada deskripsi Pull Request agar issue otomatis ditutup ketika perubahan digabungkan ke default branch.
- Pastikan perubahan sudah diperiksa dan tidak memiliki konflik sebelum merge.

Contoh deskripsi Pull Request:

```text
## Summary
- Add login endpoint
- Implement authentication logic

Closes #2
```

---

**Note:** This project is currently under development.

## Barcode Internal & Cetak Label

| Method | Path | Role | Keterangan |
| ------ | ---- | ---- | ---------- |
| POST | `/api/products/{productId}/variants/{variantId}/barcodes/generate` | admin | Body opsional `{ "reason" }` |
| POST | `/api/products/barcode-labels` | owner, admin | Payload label siap cetak |

**Aturan kode internal:** EAN-13 = `29` + nomor urut 10 digit + check digit, `barcodeSource: "internal"`.
Hanya untuk varian tanpa barcode (409 jika sudah punya barcode lain, 200 jika sudah punya kode
internal). Jalankan `npm run prisma:deploy` untuk membuat sequence-nya. Dicatat sebagai audit
`barcode.generate`.

**Request label** (`label` opsional; default 40 x 30 mm, 203 dpi):

```json
{ "items": [{ "variantId": "5", "copies": 3 }], "label": { "widthMm": 40, "heightMm": 30, "dpi": 203 } }
```

Response: `{ label, totalCopies, labels: [{ variantId, productName, variantName, sellingPrice,
barcodeValue, symbology, copies, svg }] }`. Label yang terlalu sempit untuk kodenya ditolak 422.

**Di frontend:** tampilkan tiap `svg` sebanyak `copies`, satu per halaman, dengan CSS
`@page { size: 40mm 30mm; margin: 0 }` (samakan dengan `label`), lalu cetak pada skala 100%.
