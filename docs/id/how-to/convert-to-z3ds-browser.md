# Cara mengompres 3DS ke Z3DS dan ZCCI online

Kompres berkas `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, atau `.app` langsung di browser dengan pengonversi Z3DS ini. Berkas tetap di perangkat Anda.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Tambahkan berkas Nintendo 3DS](#tambahkan-berkas-nintendo-3ds)
- [Buat berkas terkompresi](#buat-berkas-terkompresi)
- [Coba dengan kartrid latihan](#coba-dengan-kartrid-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Tambahkan berkas Nintendo 3DS

1. Buka [Compress](https://rom-weaver.com/compress-files).
2. Tambahkan satu berkas `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, atau `.app` ke bagian **Inputs**. Anda juga dapat memilihnya dengan **Choose a Nintendo 3DS file** di halaman ini, atau meletakkannya di sini untuk membukanya di Compress.
3. Hapus berkas lain sebelum memilih format keluaran.

Jika ROM ada di dalam ZIP, 7z, atau berkas 3DS yang sudah terkompresi, tambahkan berkas itu ke Compress. Pilih ROM-nya, lalu pilih **Add 1 file**.

## Buat berkas terkompresi

1. Di bagian **Output**, pilih **Z3DS**.
2. Masukkan nama berkas keluaran tanpa ekstensi.
3. Gunakan tingkat kompresi bawaan atau buka **Options** untuk mengubahnya.
4. Pilih **Compress & download** dan tunggu hingga proses selesai.
5. Berkas terkompresi terunduh saat sudah siap. Jika tidak tersimpan, pilih tombol **Download**.

Pilihan Z3DS mencakup semua subtipe 3DS yang didukung. Misalnya, berkas `.cia` menghasilkan `.zcia`, sedangkan `.3dsx` menghasilkan `.z3dsx`.

Pertahankan ekstensi yang diberikan Compress. [Referensi nama berkas Z3DS](../../reference/formats.md#z3ds-filename-variants) (bahasa Inggris) mencantumkan semua pemetaannya.

Jika Z3DS tidak tersedia, periksa ekstensi masukan dan sisakan satu berkas di bagian **Inputs**. Mengganti ekstensi tidak mengubah isi, dan kompresi Z3DS gagal untuk berkas yang bukan berisi data 3DS.

## Coba dengan kartrid latihan

Ekstrak [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) untuk mendapatkan `practice-cartridge.cci`, citra kartrid buatan berukuran 1.048.576 bita. Tambahkan ke Compress dan pilih **Z3DS**. Hasilnya adalah `practice-cartridge.zcci`.

Ekstrak berkas baru Anda, lalu periksa CCI sekali lagi. SHA-1 keduanya adalah `71a452b2343241da261b0efb08603f1a9b1e3c1c`, karena Z3DS tidak menghilangkan data.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| Pilihan **Z3DS** tidak ada di **Output** | Sisakan satu berkas di bagian **Inputs** dan pastikan ekstensinya ada di [daftar di atas](#tambahkan-berkas-nintendo-3ds). |
| Kompresi gagal | Berkas tidak berisi data 3DS, apa pun namanya. Dapatkan kembali berkas aslinya. |
| Memori atau ruang penyimpanan habis | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (bahasa Inggris). |

## Periksa hasilnya

Uji berkas terkompresi di emulator yang mendukung subtipe Z3DS-nya. Simpan berkas asli sampai hasilnya selesai diperiksa.

Untuk memeriksa bita yang belum dikompresi, [ekstrak berkas terkompresi](extract-z3ds-browser.md). Bandingkan checksum-nya dengan berkas asli di [Checksum](https://rom-weaver.com/file-checksum).

Sediakan ruang kosong untuk berkas asli dan keluaran terkompresi. Kompresi tidak mendekripsi ROM dan tidak mengubah paket CIA menjadi citra kartrid. Untuk itu, ikuti [panduan mengubah CIA ke CCI](convert-cia-to-cci-browser.md).

Untuk mengubah gim lebih dulu, [terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris); Apply dapat menyimpannya dalam bentuk terkompresi.

[Menentukan format kompresi](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (bahasa Inggris) menjelaskan kompatibilitas Z3DS. Untuk cakram GameCube dan Wii, gunakan [panduan mengubah ISO ke RVZ](convert-to-rvz-browser.md).
