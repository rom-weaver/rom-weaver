# Cara mengubah RVZ ke ISO online

Ekstrak citra cakram GameCube atau Wii RVZ menjadi ISO langsung di browser. Tidak perlu memasang Dolphin, dan gim Anda tetap di perangkat Anda.

<!-- START doctoc -->
## Table of contents

- [Ekstrak ISO](#ekstrak-iso)
- [Coba dengan cakram latihan](#coba-dengan-cakram-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa kompatibilitas dan penyimpanan](#periksa-kompatibilitas-dan-penyimpanan)

<!-- END doctoc -->

## Ekstrak ISO

Untuk mulai langsung di sini, pilih **Pilih berkas CHD atau RVZ** di halaman ini, atau jatuhkan berkas `.rvz` Anda ke halaman.

1. Atau buka [Ekstrak](https://rom-weaver.com/extract-files) dan tambahkan satu berkas `.rvz` ke bagian **Arsip**.
2. Tunggu hingga berkas `.iso` Anda muncul di bagian **Files**, dengan mempertahankan nama berkas RVZ Anda (mengubah `.rvz` menjadi `.iso`).
3. Pastikan berkas ISO tetap dicentang.
4. Pilih **Unduh 1 berkas** dan simpan berkas `.iso`.

**Ekstrak** menangani satu citra cakram sekaligus. Tunggu sampai unduhan selesai sebelum menambahkan berkas lain.

## Coba dengan cakram latihan

Unduh [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz), lalu tambahkan ke **Ekstrak**. Berkas berukuran 2.728 bita ini adalah berkas uji GameCube kecil, bukan gim yang dapat dimainkan, sehingga emulator tidak dapat menjalankannya.

**Ekstrak** menghasilkan `practice-disc.iso` (`1.048.576` bita). Checksum SHA-1 (sidik jari digital) berkas itu di [Checksum berkas](https://rom-weaver.com/file-checksum) adalah `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **bukan arsip atau citra cakram yang dapat dibuka Ekstrak** | Isi berkas bukan RVZ, apa pun nama berkasnya. Unduh atau salin kembali berkas `.rvz` yang asli. |
| Ekstraksi berhenti di tengah jalan karena galat | RVZ tidak lengkap atau rusak. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin atau unduh ulang. |
| Halaman kehabisan memori atau ruang penyimpanan | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [ekstraksi lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (bahasa Inggris). |

## Periksa kompatibilitas dan penyimpanan

RVZ menghemat ruang penyimpanan untuk cakram GameCube dan Wii. ISO biasa memakan lebih banyak ruang, sekitar 1,4 GB untuk cakram GameCube atau 4,4 GB untuk cakram Wii standar, tetapi berfungsi di lebih banyak alat.

Sediakan ruang kosong yang cukup untuk ISO hasil ekstraksi, ruang kerja browser, dan berkas unduhan yang disimpan. Batas memori dan penyimpanan browser bervariasi menurut perangkat, jadi biarkan tab ini tetap terbuka sampai unduhan selesai. Jika galat memori atau penyimpanan berulang, gunakan [ekstraksi lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (bahasa Inggris).

Misalnya, `my-disc.rvz` diekstrak menjadi `my-disc.iso`. Jika Anda masih menyimpan ISO asli, bandingkan checksum-nya di [Checksum berkas](https://rom-weaver.com/file-checksum) dengan `.iso` hasil ekstraksi, bukan dengan checksum `.rvz`. Simpan RVZ sampai Anda menguji ISO-nya.

Untuk format lain, gunakan [Ekstrak berkas](../../how-to/extract-files-browser.md) (bahasa Inggris). [Memilih format kompresi](../../explanation/compression-formats.md) (bahasa Inggris) membandingkan RVZ dengan format lain.

Anda tidak memerlukan ISO hanya untuk menerapkan patch. [Terapkan patch pada cakram GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) (bahasa Inggris) langsung sebagai RVZ.

Untuk mengompres ISO kembali, ikuti [Ubah ISO ke RVZ](convert-to-rvz-browser.md).
