# Cara mengubah ISO atau BIN/CUE ke CHD online

Kompres ISO atau BIN/CUE menjadi CHD langsung di browser. Anda tidak perlu membuat akun atau mengunggah berkas.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Tambahkan satu cakram](#tambahkan-satu-cakram)
- [Ubah BIN/CUE dengan beberapa trek ke CHD](#ubah-bincue-dengan-beberapa-trek-ke-chd)
- [Buat dan unduh CHD](#buat-dan-unduh-chd)
- [Jika pilihan CHD tidak tersedia](#jika-pilihan-chd-tidak-tersedia)
- [Periksa hasil dan ruang penyimpanan](#periksa-hasil-dan-ruang-penyimpanan)

<!-- END doctoc -->

## Tambahkan satu cakram

1. Buka [Compress](https://rom-weaver.com/compress-files?output=chd).
2. Untuk DVD, tambahkan berkas `.iso` saja. Untuk CD atau GD-ROM, tambahkan berkas `.cue` atau `.gdi` beserta semua treknya. Anda juga dapat memilih berkas dengan **Choose an ISO or CUE/BIN disc** di halaman ini. Atau letakkan di sini untuk membukanya di Compress.
3. Pastikan bagian **Inputs** hanya berisi berkas dari satu cakram.

Jika Anda membuka Compress dari halaman ini, **CHD** terpilih otomatis setelah berkasnya memenuhi syarat. Pilihan **Output** lain yang Anda buat tetap dipertahankan.

Jika berkas masih dalam ZIP atau 7z, tambahkan arsip tersebut. Pilih ISO atau seluruh berkas CUE dan BIN untuk satu cakram. Pilih **Add 1 file** atau **Add N files** sesuai jumlah berkas.

## Ubah BIN/CUE dengan beberapa trek ke CHD

Misalnya, `gim.cue` mencantumkan `trek01.bin` dan `trek02.bin`. Tambahkan ketiga berkas sekaligus, termasuk trek audio. Pertahankan nama asli setiap trek agar sesuai dengan isi CUE.

Jika pilihan **CHD** tidak muncul, periksa bagian **Inputs**.

- Tambahkan berkas BIN untuk setiap baris `FILE` dalam CUE.
- Pastikan setiap nama berkas trek unik, meskipun treknya berasal dari folder berbeda.
- Keluarkan berkas CUE kedua dan berkas lain yang tidak tercantum dalam CUE.

Jika hanya ada satu BIN tanpa CUE, rom-weaver [memeriksa isinya](../../reference/formats.md#container-and-compression-formats) (bahasa Inggris). Pilihan **CHD** tersedia jika ukuran sektor sesuai dan isinya dikenali sebagai CD. Mengganti ekstensi BIN menjadi ISO tidak mengubah susunan sektor.

## Buat dan unduh CHD

1. Di bagian **Output**, pilih **CHD**.
2. Biarkan nama di sebelah `.chd` atau masukkan nama baru tanpa ekstensi. Misalnya, ketik `gim` untuk menghasilkan `gim.chd`.
3. Gunakan pengaturan bawaan atau buka **Options** untuk memilih metode kompresi.
4. Pilih **Compress & download** dan tunggu hingga proses selesai.
5. Berkas `.chd` terunduh saat sudah siap. Jika tidak tersimpan, pilih tombol **Download**.

## Jika pilihan CHD tidak tersedia

Untuk satu ISO, ukuran berkas harus kelipatan 2.048 atau 2.352 bita. Jika ukurannya tidak sesuai, Anda tetap dapat memilih **ZIP** atau **7z**. Pilihan **RVZ** juga tersedia jika rom-weaver mengenali cakram GameCube atau Wii.

**Compress** hanya membuat CHD dari CD, GD-ROM, dan DVD. Untuk citra hard disk atau data mentah, pilih keluaran **CHD** di **Apply** atau **Weave**. Lihat juga [panduan kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (bahasa Inggris).

## Periksa hasil dan ruang penyimpanan

Sediakan ruang untuk berkas asli, trek sementara, hasil kompresi, dan salinan yang diunduh. Besarnya penghematan ruang bergantung pada isi cakram. Jika memori atau ruang penyimpanan sering habis, coba [kompresi lokal](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (bahasa Inggris).

Dukungan CHD bergantung pada sistem dan versi emulator. [Ekstrak kembali CHD](extract-chd-browser.md) dan uji gim di emulator sebelum menghapus berkas asli.

Untuk mengubah gim PS2 lebih dulu, [terapkan patch pada cakramnya](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris). Apply dapat menyimpan hasilnya sebagai CHD.

Untuk DVD, bandingkan checksum kedua ISO dengan [Checksum](https://rom-weaver.com/file-checksum). Untuk CD, bandingkan trek hanya jika kedua hasil memakai pembagian berkas BIN yang sama. Anda juga dapat mencoba [latihan dengan cakram contoh](../../tutorials/patch-compressed-disc.md) (bahasa Inggris).
