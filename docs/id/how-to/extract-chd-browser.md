# Ubah CHD ke ISO, BIN/CUE, atau GDI

Ekstrak citra cakram CHD menjadi ISO, BIN/CUE, atau GDI langsung di browser tanpa memasang aplikasi, mengunggah berkas, atau membuat akun.

DVD diekstrak menjadi ISO. CD diekstrak menjadi BIN/CUE. GD-ROM Dreamcast diekstrak menjadi BIN/CUE secara bawaan, atau menjadi GDI saat **Pisahkan BIN per trek** aktif.

<!-- START doctoc -->
## Table of contents

- [Ekstrak isi cakram](#ekstrak-isi-cakram)
- [Unduh berkas cakram](#unduh-berkas-cakram)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasil dan penyimpanan](#periksa-hasil-dan-penyimpanan)

<!-- END doctoc -->

## Ekstrak isi cakram

Untuk mulai langsung di sini, pilih **Pilih berkas CHD atau RVZ** di halaman ini, atau jatuhkan berkas `.chd` Anda ke halaman.

1. Atau buka [Ekstrak](https://rom-weaver.com/extract-files) dan tambahkan satu berkas `.chd` ke bagian **Arsip**.
2. Tunggu hingga berkas hasil ekstraksi muncul di bagian **Files**. CD atau GD-ROM menghasilkan satu berkas `.bin` dan satu berkas `.cue` secara bawaan.
3. Untuk CD multi-trek atau GD-ROM Dreamcast, **Opsi** muncul di **Files** dengan pilihan **Pisahkan BIN per trek**. Biarkan nonaktif untuk sebagian besar emulator CD, atau aktifkan jika alat atau emulator Dreamcast Anda memerlukan satu `.bin` per trek (atau trek `.gdi`).

**Ekstrak** menangani satu citra cakram sekaligus. Anda dapat membatalkan dari bilah kemajuan, dan memilih **Ekstrak lagi** untuk menjalankan ulang dengan tata letak trek yang diubah.

## Unduh berkas cakram

Semua berkas yang diekstrak dipilih secara bawaan.

1. Untuk DVD (satu berkas `.iso`), pilih **Unduh 1 berkas**.
2. Untuk CD atau GD-ROM, biarkan lembar `.cue` atau `.gdi` serta semua berkas treknya tetap terpilih, lalu pilih tombol unduh ZIP (seperti **Unduh 2 berkas sebagai ZIP**).
3. Saat ZIP selesai dibuat, browser akan menyimpannya. Jika tidak tersimpan otomatis, pilih **Unduh `<nama>.zip`**.
4. Ekstrak berkas ZIP yang diunduh sebelum membuka cakram.
5. Buka berkas `.iso`, `.cue`, atau `.gdi` di emulator Anda (bukan berkas trek `.bin`).

Simpan lembar `.cue` atau `.gdi` bersama semua berkas treknya dalam folder yang sama dengan nama berkas aslinya. Tidak semua CHD bisa menjadi ISO, dan mengganti nama berkas `.bin` menjadi `.iso` tidak akan berfungsi.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **bukan arsip atau citra cakram yang dapat dibuka Ekstrak** | Isi berkas bukan CHD yang valid, apa pun nama berkasnya. Unduh atau salin kembali berkas `.chd` yang asli. |
| CHD gagal dibuka | Berkas biasanya tidak lengkap. Bandingkan ukuran atau checksum (sidik jari digital) dengan sumbernya, lalu salin atau unduh ulang. |
| Anda mengharapkan ISO, tetapi mendapat BIN/CUE | CHD berisi gim CD, bukan DVD. Buka berkas `.cue` di emulator Anda. |
| Halaman kehabisan memori atau ruang penyimpanan | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [ekstraksi lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-a-chd) (bahasa Inggris). |

## Periksa hasil dan penyimpanan

Sediakan ruang kosong yang cukup di perangkat Anda untuk cakram yang diekstrak, ruang kerja browser, dan berkas unduhan yang disimpan. Batas penyimpanan dan memori browser bervariasi menurut perangkat, jadi biarkan tab ini tetap terbuka sampai unduhan selesai. Jika galat memori atau penyimpanan berulang, gunakan [ekstraksi lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-a-chd) (bahasa Inggris).

Sebelum menghapus `.chd` Anda, pastikan semua trek tersedia dan uji cakram yang diekstrak di emulator Anda. Untuk mencoba CHD latihan kecil lebih dulu, ikuti [tutorial cakram contoh](../../tutorials/patch-compressed-disc.md) (bahasa Inggris).

Anda tidak perlu mengekstrak CHD PS2 hanya untuk menerapkan patch. [Terapkan patch pada gim PS2](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris) langsung dalam format CHD.

Untuk mengompres cakram lagi, gunakan [pengonversi CHD](convert-to-chd-browser.md) atau ikuti [Ubah cakram BIN/CUE ke CHD](convert-to-chd-browser.md#ubah-cakram-bincue-ke-chd). Untuk arsip lain, ikuti [Ekstrak berkas](../../how-to/extract-files-browser.md) (bahasa Inggris).
