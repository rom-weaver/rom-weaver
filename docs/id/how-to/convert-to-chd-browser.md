# Ubah ISO atau BIN/CUE ke CHD online

Kompres citra cakram ISO, BIN/CUE, atau GDI menjadi CHD langsung di browser. Cakram Anda tetap di perangkat, tanpa unggahan atau akun.

<!-- START doctoc -->
## Table of contents

- [Tambahkan cakram](#tambahkan-cakram)
- [Buat berkas CHD](#buat-berkas-chd)
- [Ubah cakram BIN/CUE ke CHD](#ubah-cakram-bincue-ke-chd)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa kompatibilitas dan penyimpanan](#periksa-kompatibilitas-dan-penyimpanan)

<!-- END doctoc -->

## Tambahkan cakram

Untuk mulai langsung di sini, pilih **Pilih cakram ISO atau CUE/BIN** di halaman ini, atau jatuhkan berkas cakram Anda ke halaman. Pemilih itu menyaring berkas `.iso`, `.cue`, dan `.bin`. Untuk cakram `.gdi`, jatuhkan `.gdi` dan semua berkas treknya ke halaman ini, atau tambahkan langsung di **Kompres**.

1. Buka [Kompres](https://rom-weaver.com/compress-files?output=chd).
2. Tambahkan berkas `.iso` Anda, atau tambahkan lembar `.cue` atau `.gdi` bersama setiap berkas trek yang tercantum di dalamnya.
3. Sisakan hanya berkas dari satu cakram itu di bagian **Masukan**.

Anda juga dapat langsung menambahkan arsip `.zip` atau `.7z` tanpa mengekstraknya lebih dulu. Pilih ISO atau set CUE/BIN lengkap di dalamnya, lalu pilih **Tambahkan 1 berkas** (atau **Tambahkan 2 berkas**, dan seterusnya).

Jika Anda menambahkan satu berkas `.bin`, **Kompres** meminta lembar `.cue`-nya dan berkas trek lainnya. Setelah semua berkas yang diperlukan berada di **Masukan**, **Kompres** memilih `.chd` otomatis kecuali Anda sudah memilih format lain.

Untuk CD dengan musik atau dialog suara, pastikan menyertakan semua trek audio. Lihat [Ubah cakram BIN/CUE ke CHD](#ubah-cakram-bincue-ke-chd) di bawah.

## Buat berkas CHD

1. Di bagian **Keluaran**, pastikan `.chd` terpilih di menu tarik-turun format.
2. Pertahankan nama di sebelah `.chd`, atau ketik nama berkas baru tanpa ekstensi.
3. Pertahankan pengaturan bawaan, atau buka **Opsi** untuk menyesuaikan kompresi.
4. Pilih **Kompres & unduh** dan tunggu hingga browser selesai.
5. Berkas `.chd` Anda terunduh saat sudah siap. Jika tidak tersimpan, pilih **Download again** (atau tombol unduh nama berkasnya).

CHD hanya berfungsi dengan citra cakram CD, Dreamcast GD-ROM, atau DVD yang lengkap, bukan berkas kartrid atau berkas `.bin` yang diganti namanya. **Keluaran** hanya menawarkan `.chd` jika **Masukan** berisi cakram yang kompatibel. Masukan lain menawarkan `.zip` atau `.7z` (serta `.rvz` untuk cakram GameCube atau Wii, bahkan yang sudah dipangkas).

Untuk citra hard disk atau `.bin` mentah, pilih `.chd` sebagai keluaran di **Terapkan** atau **Weave**. Untuk jenis masukan lain, lihat [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) dan [referensi format](../../reference/formats.md#container-and-compression-formats) (keduanya bahasa Inggris).

## Ubah cakram BIN/CUE ke CHD

Lembar cue (`.cue`) adalah berkas teks biasa yang mencantumkan nama berkas dan urutan trek cakram. Dump CD dua trek sering terlihat seperti ini.

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Tambahkan ketiga berkas ke **Masukan** dan pilih `.chd`. Masukkan `game` sebagai nama berkas keluaran, lalu pilih **Kompres & unduh**. Kedua trek dikemas menjadi `game.chd`.

Jika lembar cue hanya mencantumkan satu berkas `.bin`, tambahkan hanya `.bin` itu dan `.cue`-nya.

Jika `.chd` tidak ada di **Keluaran**, periksa berkas di **Masukan**.

- Tambahkan setiap berkas trek yang tercantum di dalam lembar cue.
- Pulihkan trek yang diganti namanya ke nama persis di dalam berkas `.cue` (huruf besar/kecil dan folder tidak masalah).
- Jika dua trek memiliki nama dasar yang sama, ubah namanya dan buka berkas `.cue` di Notepad atau TextEdit untuk memperbarui daftar nama `.bin` agar cocok.
- Hapus lembar `.cue` tambahan atau berkas apa pun yang tidak tercantum di dalam lembar cue.
- Tambahkan lembar `.cue` jika Anda hanya menambahkan berkas `.bin`.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| `.chd` tidak ada di **Keluaran** | Untuk CD, periksa [lembar cue dan treknya](#ubah-cakram-bincue-ke-chd). Untuk ISO atau BIN tunggal, berkas harus berupa citra cakram lengkap (kelipatan utuh sektor cakram 2.048 atau 2.352 bita) dan lolos pemeriksaan cakram di [referensi format](../../reference/formats.md#container-and-compression-formats) (bahasa Inggris). Mengganti nama `.bin` menjadi `.iso` tidak mengonversinya. |
| `.bin` hanya menawarkan `.zip` dan `.7z` | Tambahkan lembar `.cue`-nya. Berkas `.bin` kartrid tidak dapat menjadi CHD. |
| Halaman kehabisan memori atau ruang penyimpanan | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (bahasa Inggris). |

## Periksa kompatibilitas dan penyimpanan

CHD memperkecil berkas cakram sambil mempertahankan tata letak cakram sepenuhnya. Dukungan emulator bervariasi menurut konsol dan versi emulator.

Sediakan ruang kosong di perangkat Anda untuk berkas sumber, ruang kerja browser, berkas keluaran, dan unduhan. Batas penyimpanan dan memori browser bervariasi menurut perangkat, dan penghematan ruang tidak dijamin. Jika galat memori atau penyimpanan berulang, gunakan [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (bahasa Inggris).

Sebelum menghapus cakram asli Anda, uji `.chd` di emulator Anda. Anda juga dapat mengekstraknya dan membandingkan checksum (sidik jari digital) ISO DVD di [Checksum berkas](https://rom-weaver.com/file-checksum). Bandingkan checksum trek CD hanya jika kedua salinan memakai tata letak trek yang sama (satu `.bin` gabungan vs berkas `.bin` terpisah per trek).

Untuk menguji alur kerja dengan aman terlebih dahulu, coba [tutorial cakram contoh](../../tutorials/patch-compressed-disc.md) (bahasa Inggris). Untuk mematch gim PS2 sebelum mengompres, [terapkan patch pada cakramnya](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris) dan pilih `.chd` sebagai keluaran.

Untuk membongkar CHD nanti, ikuti [Ubah CHD ke ISO, BIN/CUE, atau GDI](extract-chd-browser.md). [Memilih format kompresi](../../explanation/compression-formats.md) (bahasa Inggris) membandingkan CHD dengan RVZ dan arsip.
