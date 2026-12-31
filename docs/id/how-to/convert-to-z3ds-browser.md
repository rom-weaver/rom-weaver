# 3DS ke Z3DS/ZCCI: kompres ROM 3DS

Perkecil berkas Nintendo 3DS ke Z3DS di browser agar lebih hemat ruang dan tetap berjalan di emulator seperti Azahar. Berkas tetap di perangkat.

Masukan yang didukung adalah gim kartrid (`.3ds`, `.cci`), paket pemasangan (`.cia`), serta aplikasi mandiri atau homebrew (`.cxi`, `.app`, `.3dsx`). **Kompres** mengubah `.3ds` atau `.cci` menjadi `.zcci`, `.cxi` atau `.app` menjadi `.zcxi`, `.cia` menjadi `.zcia`, dan `.3dsx` menjadi `.z3dsx`.

<!-- START doctoc -->
## Table of contents

- [Tambahkan berkas Nintendo 3DS](#tambahkan-berkas-nintendo-3ds)
- [Buat berkas terkompresi](#buat-berkas-terkompresi)
- [Coba dengan kartrid latihan](#coba-dengan-kartrid-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Tambahkan berkas Nintendo 3DS

1. Buka [Kompres](https://rom-weaver.com/compress-files).
2. Tambahkan satu berkas `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, atau `.app` ke bagian **Masukan**. Anda juga dapat memakai **Pilih berkas Nintendo 3DS** di halaman ini, atau meletakkannya di sini untuk membukanya di **Kompres**.
3. Hapus berkas lain dari **Masukan** sebelum memilih format keluaran.

Untuk ROM di dalam `.zip`, `.7z`, atau berkas 3DS yang sudah terkompresi, tambahkan berkas itu ke **Kompres**. Pilih ROM di dalamnya, lalu pilih **Tambahkan 1 berkas**.

## Buat berkas terkompresi

1. Di bagian **Keluaran**, pilih format terkompresi yang sesuai (**.zcci** untuk `.3ds`/`.cci`, **.zcxi** untuk `.cxi`/`.app`, **.zcia** untuk `.cia`, atau **.z3dsx** untuk `.3dsx`).
2. Ubah nama berkas keluaran jika diinginkan (tanpa ekstensi berkas).
3. Pertahankan tingkat kompresi bawaan, atau buka **Opsi** untuk mengubahnya.
4. Pilih **Kompres & unduh** (atau **Kompres** di sebagian browser ponsel) dan tunggu hingga selesai.
5. Berkas terkompresi terunduh saat sudah siap. Jika tidak tersimpan otomatis, pilih tombol **Download again** (atau **Unduh**) yang tampil bersama nama berkasnya.

**Kompres** menampilkan ekstensi terkompresi persis yang cocok dengan berkas yang Anda tambahkan (misalnya `.3ds` menghasilkan **.zcci**, sedangkan `.cia` menghasilkan **.zcia**). Pertahankan ekstensi yang diberikan **Kompres**. [Referensi nama berkas Z3DS](../../reference/formats.md#z3ds-filename-variants) (bahasa Inggris) mencantumkan setiap pemetaannya.

Jika format terkompresi tidak ada di **Keluaran**, periksa ekstensi berkas dan sisakan satu berkas saja di **Masukan**. Mengganti nama ekstensi berkas tidak mengubah isinya, dan kompresi gagal jika berkas bukan berisi data 3DS yang asli.

## Coba dengan kartrid latihan

[Ekstrak](extract-z3ds-browser.md) [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) untuk mendapatkan `practice-cartridge.cci`, berkas uji berukuran 1.048.576 bita (bukan gim asli). Tambahkan ke **Kompres** dan pilih **.zcci** untuk membuat `practice-cartridge.zcci`.

Ekstrak berkas baru Anda dan periksa `practice-cartridge.cci` di [Checksum berkas](https://rom-weaver.com/file-checksum). Checksum SHA-1-nya (sidik jari digital) adalah `71a452b2343241da261b0efb08603f1a9b1e3c1c` di kedua kalinya, karena Z3DS bersifat lossless (tidak ada data yang hilang atau berubah).

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **.zcci**, **.zcxi**, **.zcia**, atau **.z3dsx** tidak ada di **Keluaran** | Sisakan satu berkas di bagian **Masukan** dan pastikan ekstensinya ada di [daftar di atas](#tambahkan-berkas-nintendo-3ds). |
| Kompresi gagal | Berkas bukan data 3DS yang valid, apa pun namanya. Salin atau unduh kembali berkas aslinya. |
| Halaman kehabisan memori atau ruang penyimpanan | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (bahasa Inggris). |

## Periksa hasilnya

Uji berkas terkompresi di emulator yang mendukung format Z3DS-nya. Simpan berkas asli sampai hasilnya selesai diperiksa.

Untuk memverifikasi data sebelum dikompresi, [ekstrak berkas terkompresi](extract-z3ds-browser.md), tambahkan ke [Checksum berkas](https://rom-weaver.com/file-checksum), lalu tempel checksum asli ke **Compare with an expected checksum**.

Sediakan ruang kosong yang cukup untuk berkas asli dan keluaran terkompresi. Kompresi tidak menghapus enkripsi konsol Nintendo (sehingga dump yang terenkripsi tetap tidak akan berjalan di emulator). Kompresi juga tidak mengubah paket pemasangan `.cia` menjadi citra kartrid; untuk itu, ikuti [CIA ke CCI](convert-cia-to-cci-browser.md).

Untuk menerapkan mod atau terjemahan gim lebih dulu, [terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris); halaman **Terapkan** dapat menyimpan berkas hasil patch dalam bentuk terkompresi.

[Memilih format kompresi](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (bahasa Inggris) menjelaskan kompatibilitas Z3DS. Untuk cakram GameCube dan Wii, gunakan [ISO ke RVZ](convert-to-rvz-browser.md).
