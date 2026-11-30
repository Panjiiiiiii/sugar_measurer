# Scale Bridge — Jembatan Timbangan

Program kecil yang berjalan di **PC timbangan** setiap cabang. Program ini membaca berat
dari program vendor timbangan (`http://localhost:5101/api/weight/last`) lalu meneruskannya
ke aplikasi web di Chrome melalui alamat:

```
http://localhost:17801/weight
```

Alamat ini **sama di semua cabang**. Yang berbeda hanya file `scale-bridge.config.json` di tiap PC.

```
Chrome (aplikasi web HTTPS) → http://localhost:17801 (scale-bridge) → http://localhost:5101 (program vendor) → timbangan
```

Kenapa perlu bridge? Program vendor tidak mengirim header CORS, jadi Chrome menolak
aplikasi web membaca berat secara langsung. Bridge menambahkan header itu, tetapi hanya untuk
alamat aplikasi web yang diizinkan, dan hanya menerima permintaan dari PC itu sendiri.

---

## 1. Pasang (install)

Yang dibutuhkan: `scale-bridge.exe`, `scale-bridge.config.example.json`, `install.ps1`,
dan `uninstall.ps1` dalam satu folder (misalnya di flashdisk atau `Downloads`).

1. Klik **Start**, ketik `PowerShell`, klik kanan **Windows PowerShell**, lalu pilih **Run as administrator**.
2. Pindah ke folder file tadi, contoh:
   ```powershell
   cd "$env:USERPROFILE\Downloads\scale-bridge"
   ```
3. Jalankan:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```
4. Program dipasang di `C:\ScaleBridge` dan **otomatis jalan setiap komputer dinyalakan**,
   walaupun belum ada yang login. Kalau program berhenti, program akan dijalankan ulang otomatis.

Pada pemasangan pertama, `C:\ScaleBridge\scale-bridge.config.json` dibuat dari contoh.
**File itu wajib diedit** (lihat langkah 2).

## 2. Isi config

### 2a. Cari nama field dari program vendor (`probe`)

Pastikan program vendor timbangan sedang berjalan. Di PowerShell:

```powershell
cd C:\ScaleBridge
.\scale-bridge.exe probe
```

Program menampilkan jawaban asli vendor dan menebak field mana yang berisi:
berat (`weight`), status stabil (`stable`), waktu (`timestamp`), satuan (`unit`), dan nomor urut (`id`).
Jalankan `probe` beberapa kali: dengan truk di atas timbangan, saat angka masih bergerak,
dan saat timbangan kosong. Bandingkan hasilnya.

### 2b. Edit file config

Buka `C:\ScaleBridge\scale-bridge.config.json` dengan Notepad (klik kanan, lalu **Open with → Notepad**).
Minimal ubah:

- `allowedOrigins`: alamat aplikasi web, contoh `["https://timbangan.perusahaan.co.id"]`
  (tanpa `/` di akhir dan tanpa path).
- `weightField` dan `stableField`: isi sesuai hasil `probe`.

Simpan file, lalu cek:

```powershell
.\scale-bridge.exe check
```

Kalau ada yang salah, pesan error menjelaskan baris yang perlu diperbaiki.
Setelah config benar, **restart bridge**:

```powershell
Stop-ScheduledTask ScaleBridge; Start-ScheduledTask ScaleBridge
```

(Kalau tidak di-restart, bridge akan mencoba lagi sendiri tiap 30 detik bila config sebelumnya error.)

### Penjelasan semua isi config

| Nama | Contoh | Arti |
|---|---|---|
| `bridgePort` | `17801` | Port bridge. **Jangan diubah**: aplikasi web memakai 17801. |
| `vendorUrl` | `"http://localhost:5101/api/weight/last"` | Alamat program vendor. |
| `vendorTimeoutMs` | `3000` | Batas tunggu jawaban vendor (milidetik). Lebih lama dari ini dianggap `vendor_timeout`. |
| `weightField` | `"data.weight"` | Letak angka berat di JSON vendor (pakai titik untuk masuk ke dalam, contoh `data.weight`). Angka atau teks angka (`"12340"`, `"12,5"`) diterima. Angka negatif atau bukan angka ditolak. |
| `stableField` | `"data.stable"` | Letak tanda "stabil" di JSON vendor. |
| `stableTrueValues` | `[true, 1, "1", "true", "stable", "STABLE"]` | Nilai yang berarti **stabil**. |
| `stableFalseValues` | `[]` | (Opsional) Nilai yang berarti **belum stabil**. Kalau kosong, semua nilai selain daftar "stabil" dianggap belum stabil. Kalau diisi, nilai yang tidak ada di kedua daftar dianggap `stable_flag_missing`. |
| `requireStable` | `true` | `true`: berat hanya dipakai kalau stabil. Kalau field stabil tidak ada, hasilnya `stable_flag_missing`. |
| `timestampField` | `""` | (Opsional) Letak waktu pembacaan di JSON vendor. Kalau diisi, pembacaan yang lebih tua dari `maxAgeSeconds` ditolak (`stale_reading`). Kosong = tidak dicek. |
| `maxAgeSeconds` | `10` | Umur maksimal pembacaan (detik), hanya jika `timestampField` diisi. |
| `maxUnchangedSeconds` | `0` | Hanya dipakai jika **tidak ada** timestamp. Jika > 0, berat yang tidak berubah lebih lama dari ini ditolak (`stale_reading`). 0 = mati. Lihat catatan di bawah. |
| `rejectBelowKg` | `0` | Jika > 0, berat stabil di bawah angka ini ditolak (`below_minimum`). 0 = mati. Lihat catatan di bawah. |
| `inputUnit` | `"kg"` | Satuan dari vendor: `kg`, `g`, `kuintal`, atau `ton`. Bridge selalu mengirim **kg**. |
| `multiplier` | `1` | Pengali tambahan (jarang dipakai, misalnya kalau vendor mengirim berat dibagi 10). |
| `decimals` | `0` | Jumlah angka di belakang koma. Aplikasi memakai kg bulat, jadi biarkan `0`. |
| `cacheMs` | `400` | Jawaban vendor dipakai ulang selama ini (milidetik), supaya vendor tidak dibanjiri permintaan. |
| `allowedOrigins` | `["https://app.contoh.co.id"]` | Alamat aplikasi web yang boleh membaca berat. **Tidak boleh** `*`. Nilai berisi `<...>` dianggap belum diisi dan diabaikan. |
| `allowPreviewOrigins` | `false` | Jika `true`, origin dengan satu `*` di bagian depan (contoh `"https://app-*.vercel.app"`) ikut diizinkan. Hanya untuk staging/preview. |
| `token` | `""` | (Opsional) Jika diisi (minimal 16 karakter), aplikasi web wajib mengirim header `X-Bridge-Token` yang sama (`NEXT_PUBLIC_SCALE_BRIDGE_TOKEN`). Token ini terlihat di browser, jadi **bukan rahasia**. Lihat laporan teknis. |
| `rateLimitPerSecond` | `20` | Batas permintaan per detik. |

**Catatan `maxUnchangedSeconds`:** tanpa timestamp dari vendor, bridge tidak bisa tahu apakah
angka itu sisa truk sebelumnya. Bridge hanya bisa melihat berapa lama angkanya **tidak berubah**.
Masalahnya, truk yang diam di atas timbangan juga memberi angka yang sama terus.
Kalau batasnya terlalu kecil, truk yang menunggu lama akan ditolak. Kalau terlalu besar,
sisa berat truk sebelumnya bisa lolos. Karena itu default-nya mati (0). Lebih baik minta
vendor menyediakan timestamp atau nomor urut.

**Catatan `rejectBelowKg`:** berguna supaya timbangan kosong (0 kg) tidak terbaca sebagai berat.
Tapi tara (truk kosong) yang sangat ringan juga sah. Kalau batasnya terlalu tinggi, tara yang benar ikut ditolak.
Default-nya mati (0).

## 3. Tes

Buka Chrome di PC timbangan:

- `http://localhost:17801/health` harus menampilkan
  `{"ok":true,"version":"1.0.0","vendorReachable":true}`.
  `vendorReachable:false` berarti program vendor tidak berjalan atau alamatnya salah.
- `http://localhost:17801/weight` menampilkan berat saat ini, contoh:
  `{"ok":true,"accepted":true,"weight":12340,"unit":"kg","stable":true,...}`

Arti `reason` jika `accepted` bernilai `false`:

| reason | Arti |
|---|---|
| `not_stable` | Timbangan belum stabil (angka masih bergerak). |
| `stale_reading` | Data lama (bukan berat saat ini). |
| `stable_flag_missing` | Tanda stabil tidak ditemukan. Periksa `stableField`. |
| `below_minimum` | Berat di bawah `rejectBelowKg`. |

Kode error: `503 vendor_unreachable` berarti program vendor mati. `504 vendor_timeout` berarti vendor tidak menjawab.
`502 vendor_invalid_response` berarti jawaban vendor bukan JSON atau `weightField` salah.
`403 origin_not_allowed` berarti alamat aplikasi web belum ada di `allowedOrigins`.

Log ada di `C:\ScaleBridge\logs\scale-bridge.log`. File lama disimpan sebagai `.log.1` sampai `.log.5`,
masing-masing maksimal 1 MB.

## 4. Update ke versi baru

Taruh `scale-bridge.exe` versi baru bersama `install.ps1`, lalu jalankan lagi
`install.ps1` sebagai Administrator. Config lama **tidak ditimpa**. Setelah itu cek versinya di
`http://localhost:17801/health`.

## 5. Uninstall

PowerShell (Run as administrator), di folder `install.ps1`:

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1               # config dan log tetap disimpan
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveFiles  # hapus C:\ScaleBridge juga
```

## 6. Izin di Chrome

Chrome versi baru dapat menampilkan pertanyaan izin saat situs internet mengakses program
di komputer sendiri (localhost). Contoh teksnya: "...wants to look for and connect to any device on your
local network". Di Chrome versi terbaru, izin ini bisa muncul dengan nama "Apps on device".
Jika pertanyaan itu muncul, operator harus klik **Allow / Izinkan**. Jika terlanjur ditolak:
klik ikon di kiri alamat situs, pilih **Site settings**, ubah **Local network access** atau
**Apps on device** menjadi **Allow**, lalu muat ulang halaman. Admin IT juga bisa mengizinkan
lewat kebijakan Chrome (lihat `SCALE_BRIDGE_REPORT.md`).

---

## Untuk developer

- Runtime: Node.js 22 + TypeScript. Tidak ada dependency runtime: hanya `http`, `fetch`, `crypto`, dan `fs` bawaan Node.
- Kode ada di `src/`, test di `test/`. Folder ini **bukan** bagian dari build Next.js
  (dikecualikan di `tsconfig.json` dan `eslint.config.mjs` root).
- Perintah dev:
  ```bash
  npm install
  npm test                 # vitest (mock vendor + Chrome/Edge via playwright-core)
  npm run typecheck
  npx tsx scripts/mock-vendor.ts 5101      # vendor palsu tanpa CORS
  npx tsx src/cli.ts run --config scale-bridge.config.json
  npm run build:exe        # dist/scale-bridge.exe (Node SEA, harus di Windows)
  ```
- `scale-bridge supervise` menjalankan bridge sebagai proses anak, me-restart-nya bila
  berhenti, dan menulis log dengan rotasi. Opsi ini dipakai oleh Task Scheduler.
  Jika supervisor dimatikan, proses anak ikut berhenti sehingga port dilepas.
