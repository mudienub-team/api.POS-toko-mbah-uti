# AGENT.md

Panduan **cara menulis kode** di project ini.

## Bahasa

- Nama variabel, fungsi, tipe, file, field, komentar, dan nama test: **bahasa Inggris**.
- Bahasa lain hanya untuk isi data.

## Format

- Indentasi 2 spasi, double quote, titik koma, trailing comma pada daftar multi-baris.
- Panjang baris sekitar 100 karakter; pecah argumen atau objek yang panjang.

## Penamaan

| Jenis | Gaya | Contoh |
| --- | --- | --- |
| Variabel, fungsi | camelCase | `loadProduct` |
| Tipe, class, enum | PascalCase | `UpdateUserInput` |
| Konstanta modul | UPPER_SNAKE_CASE | `USER_NOT_FOUND` |
| File | kebab-case + layer | `price-request.service.ts` |
| Boolean | awalan `is`, `has`, `can`, `for` | `isPrimary` |

Fungsi diawali kata kerja. Hindari singkatan yang tidak umum.

## TypeScript dan import

- `strict` aktif. Jangan gunakan `any` atau `@ts-ignore`.
- Import khusus tipe wajib `import type`.
- Import antar folder memakai `@/`, di dalam modul memakai path relatif, selalu berakhiran `.js`.
- Antar modul, import hanya dari `index.ts`.
- Tipe input diturunkan dari skema: `z.infer<typeof schema>`.
- Nilai tetap yang berulang dijadikan `enum` atau konstanta, bukan string yang diketik ulang.

```ts
import { prisma } from "@/config/database.js";
import type { Prisma } from "@/generated/prisma/client.js";
import { RecordStatus } from "../constants/statuses.js";
```

## Fungsi

- Satu fungsi satu tugas. Gunakan early return daripada `if` bertingkat.
- Pakai `async`/`await`, bukan rantai `.then()`.
- Jalankan query independen dengan `Promise.all` (di luar transaksi).
- Lebih dari tiga parameter yang berkaitan: gunakan objek.
- Jangan menduplikasi logika; pindahkan ke helper atau `src/shared/`.

## Layer

- Route: hanya middleware dan pemetaan ke controller.
- Controller: ambil input, panggil service, kirim response.
- Service: business logic dan akses database. Tidak mengenal `req` atau `res`.

```ts
export async function create(req: Request, res: Response): Promise<void> {
  const data = await userService.createUser(req.body, req.user!.userId);
  sendSuccess(res, data, "User created", 201);
}
```

## Error

- Gunakan `throw new AppError(status, message)`; jangan kirim error manual dari service.
- Jangan menelan error. `catch` hanya untuk kasus yang dikenali, sisanya `throw` lagi.
- Tidak perlu `try/catch` di controller; error handler global sudah menanganinya.

## Komentar

- Jelaskan **alasan**, bukan mengulang isi kode.
- Gunakan `/** ... */` untuk fungsi yang punya aturan atau efek samping penting.
- Hapus kode mati dan `console.log` debugging.

## Test

- Database selalu di-mock (`vi.mock("@/config/database.js", ...)`), termasuk jika test
  hanya meng-import `index.ts` modul.
- Jangan import runtime dari `@/generated/...`; folder itu tidak ada saat test di CI.
- Nama test menjelaskan perilaku: `it("returns 409 when a request is already pending")`.
- Susun: siapkan, jalankan, periksa. Test tidak saling bergantung.
