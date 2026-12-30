# Ubah CHD ke ISO, BIN/CUE, atau GDI online

Ekstrak CHD di browser tanpa unggahan. DVD menghasilkan ISO, CD BIN/CUE. GD-ROM Dreamcast menghasilkan BIN/CUE, atau GDI dengan **Split BIN by track**.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Ekstrak isi CHD](#ekstrak-isi-chd)
- [Unduh hasil ekstraksi](#unduh-hasil-ekstraksi)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)
- [Jika ruang penyimpanan tidak cukup](#jika-ruang-penyimpanan-tidak-cukup)

<!-- END doctoc -->

## Ekstrak isi CHD

1. Buka [Extract](https://rom-weaver.com/extract-files).
2. Tambahkan satu berkas `.chd` ke bagian **Archive**. Anda juga dapat memilihnya dengan **Choose a CHD or RVZ file** di halaman ini. Atau letakkan di sini untuk membukanya di Extract.
3. Tunggu hingga hasil ekstraksi muncul di bagian **Files**. CD atau GD-ROM menghasilkan satu berkas BIN dan satu CUE.
4. Untuk satu BIN per trek, buka **Options** di **Files**, lalu aktifkan **Split BIN by track**. GD-ROM kemudian menghasilkan GDI beserta berkas trek.

Untuk membatalkan ekstraksi, gunakan bilah kemajuan. Pilih **Extract again** untuk memulai kembali.

## Unduh hasil ekstraksi

- Untuk DVD, pilih berkas ISO, lalu pilih **Download 1 file**.
- Untuk CD atau GD-ROM, pilih berkas CUE atau GDI beserta semua treknya. Pilih **Download N files as ZIP**. Angka pada tombol menunjukkan jumlah berkas yang dipilih.

Biarkan tab tetap terbuka sampai unduhan selesai. Jika ZIP tidak terunduh otomatis, pilih **Download `<nama>.zip`**. Ekstrak isi ZIP sebelum membuka gim di emulator.

Simpan berkas CUE atau GDI bersama semua treknya dalam satu folder. Pertahankan nama asli setiap berkas agar emulator dapat menemukan semua trek.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **is not an archive or disc image that Extract can open** | Isi berkas bukan CHD, apa pun nama berkasnya. Dapatkan kembali berkas `.chd` yang asli. |
| CHD tidak dapat dibuka | Berkas biasanya tidak lengkap. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin atau unduh ulang. |
| Anda mengharapkan ISO, tetapi mendapat BIN/CUE | CHD berisi CD, bukan DVD. Buka berkas `.cue` di emulator. |
| Memori atau ruang penyimpanan habis | Lihat [Jika ruang penyimpanan tidak cukup](#jika-ruang-penyimpanan-tidak-cukup). |

## Periksa hasilnya

Untuk CD, gunakan BIN dan CUE yang dihasilkan. Mengganti ekstensi BIN menjadi ISO tidak mengubah susunan sektor cakram.

Dalam [latihan dengan cakram contoh](../../tutorials/patch-compressed-disc.md) (bahasa Inggris), terapkan kedua patch terlebih dahulu. Dengan **Split BIN by track** nonaktif, ukuran BIN hasil ekstraksi adalah 32.768 bita. Buka [Checksum](https://rom-weaver.com/file-checksum) dan periksa SHA-1 berkas BIN. Nilainya harus sama dengan `ebce631d802abe7c450e3f6cb658f9679701fdd6`.

Pastikan semua trek tersedia dan uji gim di emulator sebelum menghapus CHD asli. Untuk menerapkan patch pada cakram PS2, Anda tidak perlu mengekstraknya dulu. [Terapkan patch pada gim PS2](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris) langsung dalam format CHD. Untuk membuat CHD kembali, ikuti [cara mengubah ISO atau BIN/CUE ke CHD](convert-to-chd-browser.md).

## Jika ruang penyimpanan tidak cukup

Sediakan ruang untuk hasil ekstraksi, berkas sementara browser, dan salinan yang diunduh. Batas penyimpanan dan memori bergantung pada perangkat. Tutup tab lain yang berat dan kosongkan ruang disk. Jika masalah berulang, coba [ekstraksi lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-a-chd) (bahasa Inggris).

Untuk format lain, lihat [panduan ekstraksi berkas](../../how-to/extract-files-browser.md) (bahasa Inggris).
