# Manual Setup Printer Dot Matrix (Epson LX) untuk Struk Timbangan

Panduan ini untuk PC timbangan yang mencetak struk 3-ply (kertas rangkap) ke printer Epson seri LX. Aplikasi mengirim teks beserta perintah ESC/P langsung ke printer, tanpa lewat driver grafik Windows. Hasilnya cepat, tebal, dan kolomnya rapi.

> **Status saat ini:** pengiriman langsung ke printer hanya jalan kalau server aplikasi berada di PC timbangan itu sendiri. Dari aplikasi di Vercel (cloud) tombol print belum bisa sampai ke printer. Perantara lokal (QZ Tray atau program kecil) adalah pekerjaan berikutnya. Sebelum itu, tes printer dengan file kalibrasi (Bagian 5).

---

## 1. Yang perlu disiapkan

| Item | Keterangan |
|---|---|
| Printer | Epson LX series (contoh LX-310), mode emulasi **ESC/P** (bukan IBM) |
| Kabel | Paralel (LPT1) atau USB, sesuai model |
| Kertas | Continuous form 3-ply, ukuran **9,5 x 11 inci** atau **9,5 x 5,5 inci** |
| PC | Windows, driver Epson LX terpasang |
| File | Dua file kalibrasi: `calibration-11in.bin` dan `calibration-5.5in.bin` |

Catat dulu empat hal ini, karena menentukan langkah berikutnya:
1. Model persis printer (tertulis di bodi).
2. Jenis koneksi: paralel atau USB.
3. Ukuran form yang dipakai: 11 inci atau 5,5 inci.
4. Apakah form sudah pre-printed (bergambar/bergaris dari percetakan).

---

## 2. Pasang kertas 3-ply

1. Matikan printer.
2. Buka cover, naikkan **tuas ketebalan kertas** (paper thickness lever) ke posisi untuk kertas rangkap. Jika kopi bawah pucat, naikkan tuas satu tingkat. Jika kertas macet atau tulisan kotor, turunkan satu tingkat. Tabel posisi ada di buku manual model kamu.
3. Pasang kertas di **tractor** (roda bergerigi) kiri dan kanan. Pastikan lubang kertas masuk semua ke gerigi dan kertas lurus, tidak miring.
4. Tutup pengunci tractor, lalu pasang cover.
5. Hidupkan printer. Tekan **Load/Eject** supaya kertas masuk ke posisi awal.
6. Atur **top of form** (posisi baris pertama), caranya di bagian 4.

---

## 3. Pasang driver dan share printer (Windows)

Langkah ini hanya perlu untuk printer USB. Untuk paralel (LPT1) lewati ke poin 3.4.

### 3.1 Pasang driver
1. Unduh driver **Epson LX (ESC/P)** sesuai model dari situs resmi Epson.
2. Pasang, lalu hubungkan printer USB dan hidupkan.
3. Cek di **Settings > Bluetooth & devices > Printers & scanners** bahwa printer muncul.

### 3.2 Share printer
1. Buka **Control Panel > Devices and Printers**.
2. Klik kanan printer > **Printer properties** > tab **Sharing**.
3. Centang **Share this printer** dan isi share name **tanpa spasi**, misalnya `EpsonLX`.

### 3.3 Cek nama share dan port
Buka PowerShell:

```powershell
Get-Printer | Select Name,ShareName,PortName
```

Kolom `ShareName` itu yang dipakai (`\\localhost\EpsonLX`).

### 3.4 Setel kertas di driver (untuk tes dan cadangan)
1. Di **Devices and Printers**, pilih printer, klik **Print server properties** di toolbar atas.
2. Tab **Forms** > centang **Create a new form**.
3. Buat form: lebar **9,5 inci**, tinggi **11 inci** (atau **5,5 inci**), beri nama jelas, misalnya `Struk 9.5x11`.
4. Di **Printing preferences** printer: pilih kertas yang baru dibuat, sumber kertas **Tractor**, dan kualitas **Draft**.

> Setelan driver ini tidak mempengaruhi file `.bin` yang dikirim langsung, tapi penting kalau suatu saat mencetak dari program lain.

---

## 4. Setel top of form dan default printer

1. Posisikan kertas sehingga perforasi (garis sobekan) berada tepat di titik sobek printer, lalu tekan **Tear Off** atau **Micro Adjust** sesuai model untuk menyesuaikan.
2. Baris pertama form harus jatuh tepat di bawah perforasi, bukan di tengah form sebelumnya.
3. Pastikan printer dalam mode emulasi **ESC/P**. Pengaturan ini ada di mode default setting printer (cara masuknya berbeda antar model, lihat manual printer: biasanya menahan kombinasi tombol sambil menyalakan printer).
4. Jangan ubah posisi kertas secara manual setelah top of form diatur, karena semua form berikutnya mengikuti posisi ini.

---

## 5. Cetak file kalibrasi (tes utama)

File kalibrasi dibuat dengan perintah `npm run print:render` di PC yang memiliki proyek. Hasilnya di folder `print-test-output/`. Salin dua file `.bin` ke PC timbangan (flashdisk).

> Pakai **cmd.exe**, bukan PowerShell. PowerShell tidak punya `copy /b`. Dari PowerShell, awali dengan `cmd /c`.

### 5.1 Printer paralel

```bat
cd /d C:\lokasi\print-test-output
copy /b calibration-11in.bin LPT1
```

### 5.2 Printer USB (shared)

```bat
cd /d C:\lokasi\print-test-output
copy /b calibration-11in.bin \\localhost\EpsonLX
```

Untuk form 5,5 inci, ganti nama file menjadi `calibration-5.5in.bin` dan pasang kertas 9,5 x 5,5 inci terlebih dahulu.

### 5.3 Yang dicek di hasil cetak

| Cek | Hasil yang benar |
|---|---|
| Kopi ke-3 (paling pucat) | Teks **DOUBLE** dan **BOLD+DOUBLE** masih terbaca |
| Penanda `L66` (form 11 inci) atau `L33` (form 5,5 inci) | Tepat di atas perforasi |
| Halaman 2 | Mulai di posisi yang sama dengan halaman 1 |
| Tepi kiri dan kanan | Tidak terpotong, penggaris 80 kolom utuh |
| Karakter | Tidak ada simbol aneh atau huruf acak |
| Baris | Rapat, tidak ada baris terloncat atau menumpuk |

---

## 6. Tabel gejala dan solusi

| Gejala | Kemungkinan penyebab | Solusi |
|---|---|---|
| Kopi ke-3 pucat | Tuas ketebalan terlalu rendah, atau pita sudah aus | Naikkan tuas satu tingkat, ganti pita |
| Tulisan kotor atau kertas macet | Tuas terlalu tinggi | Turunkan tuas satu tingkat |
| Baris pertama bergeser tiap lembar | Top of form belum diatur, atau panjang form tidak cocok | Atur ulang top of form; cek `PRINT_FORM_LENGTH_IN` |
| Satu struk memakan dua form (form kosong ikut keluar) | Byte untuk 11 inci dikirim ke form 5,5 inci | Set `PRINT_FORM_LENGTH_IN=5.5` di server |
| Penanda `L66` / `L33` jatuh di tengah form | Panjang form di printer tidak cocok | Cek ukuran kertas dan atur ulang top of form |
| Muncul karakter aneh atau huruf acak di awal | Printer bukan mode ESC/P (misalnya mode IBM) | Ubah emulasi ke ESC/P di default setting |
| Teks terpotong di tepi | Kertas miring atau tidak simetris di tractor | Pasang ulang kertas, luruskan |
| Printer tidak bereaksi sama sekali | Port salah atau printer belum online | Cek lampu Online, kabel, dan nama share/port |
| `copy /b` menolak "access denied" | Share name salah atau tidak di-share | Cek dengan `Get-Printer` dan sharing printer |
| Printer menarik kertas terlalu jauh | Panjang form tidak cocok, atau skala/mode salah | Cek `PRINT_FORM_LENGTH_IN`, cetak ulang kalibrasi |

---

## 7. Pengaturan aplikasi (environment variable)

Atur di server yang berjalan di PC timbangan:

| Variabel | Nilai | Keterangan |
|---|---|---|
| `PRINTER_PORT` | `\\.\LPT1` (default) atau `\\localhost\EpsonLX` | Nilai yang diawali `\\` dipakai apa adanya |
| `PRINT_FORM_LENGTH_IN` | `11` (default) atau `5.5` | Panjang form dalam inci |
| `PRINT_DRY_RUN` | `true` untuk uji tanpa kirim ke printer | Hanya untuk pengujian |
| `ENABLE_PRINT_TEST` | `true` | Aktifkan halaman uji `/[role]/timbangan/print-test`; matikan di produksi |

> Hanya role **operator** yang bisa mencetak. Manager, finance, dan admin akan mendapat 403 dari API print.

---

## 8. Isi struk dan hal yang perlu diperhatikan

- Teks 40 kolom, huruf draft 10 cpi, double-strike untuk seluruh struk (supaya kopi ke-3 terbaca), dan bold untuk baris NETTO dan NILAI.
- Angka memakai format Indonesia (contoh `15.230` dan `123.456,78`), rata kanan.
- Berat ditampilkan dalam **kg**. Hitungan di aplikasi memakai kuintal, tetapi struk menampilkan kg supaya NETTO x HARGA = NILAI bisa dicek di kertas.
- Berat timbangan 5 kg hasil fallback ditandai `kg*` dengan satu baris catatan.
- Nama atau plat yang panjang dipotong dengan tanda `~` atau dibungkus ke baris kedua, tidak dipotong diam-diam.
- Tanggal struk adalah tanggal transaksi aslinya, jadi cetak ulang menampilkan tanggal lama.

---

## 9. Checklist harian operator

- [ ] Printer hidup, lampu **Online** menyala.
- [ ] Kertas lurus di tractor, top of form benar.
- [ ] Tuas ketebalan di posisi untuk kertas rangkap.
- [ ] Pita (ribbon) masih gelap.
- [ ] Cetak satu struk uji dan cek kopi ke-3 sebelum jam kerja.
- [ ] Setelah selesai, tekan Tear Off untuk menyobek struk, lalu pastikan kertas berikutnya tidak maju lagi.

---

## 10. Pertanyaan yang masih perlu dijawab dari printer asli

1. Model LX persis, dan apakah sudah di mode ESC/P?
2. Koneksi: paralel, USB, atau jaringan? Apa share name-nya?
3. Ukuran form: 9,5 x 11 atau 9,5 x 5,5 inci? Pre-printed atau polos?
4. Di mana server produksi berjalan: PC timbangan, server lokal, atau Vercel?
5. Apakah manager juga perlu bisa mencetak?
6. Apakah NETTO cukup dalam kg di kertas?
7. Hasil kalibrasi: kopi ke-3 terbaca? `L66` / `L33` di atas perforasi? Halaman 2 sejajar dengan halaman 1?
