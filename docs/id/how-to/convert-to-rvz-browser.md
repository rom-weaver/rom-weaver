# Ubah ISO ke RVZ online

Kompres ISO GameCube atau Wii menjadi RVZ langsung di browser. Konverter ISO ke RVZ ini tidak mengunggah cakram Anda dan tidak memerlukan akun.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Tambahkan ISO](#tambahkan-iso)
- [Buat RVZ](#buat-rvz)
- [Coba dengan cakram latihan](#coba-dengan-cakram-latihan)
- [Jika pilihan RVZ tidak muncul](#jika-pilihan-rvz-tidak-muncul)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Tambahkan ISO

1. Buka [Compress](https://rom-weaver.com/compress-files).
2. Tambahkan satu berkas `.iso`, `.gcm`, atau `.wbfs` GameCube atau Wii ke bagian **Inputs**. Anda juga dapat memilihnya dengan **Choose an ISO file** di halaman ini. Atau letakkan di sini untuk membukanya di Compress.
3. Hapus berkas lain sebelum memilih format.

Citra harus berasal dari GameCube atau Wii. Mengganti ekstensi citra lain menjadi `.iso` tidak membuatnya cocok untuk RVZ.

Compress menerima berkas `.wbfs` yang utuh. Jika berkas Anda terbagi menjadi `.wbf1` dan bagian berikutnya, [ekstrak dulu menjadi ISO](../../how-to/extract-files-browser.md) (bahasa Inggris).

Jika cakram masih dalam ZIP atau 7z, tambahkan arsip tersebut. Pilih citra cakramnya, lalu pilih **Add 1 file**.

## Buat RVZ

1. Di bagian **Output**, pilih **RVZ**.
2. Masukkan nama berkas tanpa ekstensi.
3. Gunakan kompresi bawaan atau buka **Options** untuk mengubah tingkat kompresi atau ukuran blok.
4. Pilih **Compress & download** dan tunggu hingga proses selesai.
5. Berkas `.rvz` terunduh saat sudah siap. Jika tidak tersimpan, pilih tombol **Download**.

Ukuran blok bawaan adalah 131072 bita. Masukkan bilangan pangkat dua dari 32768 sampai 1073741824 bita, misalnya 32768, 65536, atau 1048576. Nilai yang tidak valid menampilkan galat sebelum kompresi dimulai.

Biarkan tab tetap terbuka sampai unduhan selesai.

## Coba dengan cakram latihan

Ekstrak [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) untuk mendapatkan `practice-disc.iso`, citra GameCube buatan berukuran 1.048.576 bita. Tambahkan ISO itu ke Compress dan pilih **RVZ**.

Ekstrak RVZ baru Anda, lalu periksa ISO sekali lagi. SHA-1 keduanya adalah `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`, karena RVZ tidak menghilangkan data.

## Jika pilihan RVZ tidak muncul

Sisakan satu berkas `.iso`, `.gcm`, atau `.wbfs` di bagian **Inputs**. Beberapa berkas sekaligus akan menghasilkan arsip. Pilihan RVZ hanya muncul jika rom-weaver mengenali cakram GameCube atau Wii. Untuk CD atau DVD dari konsol lain, ikuti [panduan mengubah ISO atau BIN/CUE ke CHD](convert-to-chd-browser.md).

Jika memori atau ruang penyimpanan kurang, tutup tab lain dan kosongkan ruang disk. Anda juga dapat memakai [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (bahasa Inggris).

## Periksa hasilnya

Buka RVZ di emulator yang mendukungnya. Simpan ISO asli sampai RVZ selesai diuji.

RVZ tidak menghilangkan data. Untuk memastikannya, [ubah RVZ kembali ke ISO](convert-rvz-to-iso-browser.md), lalu bandingkan kedua ISO di [Checksum](https://rom-weaver.com/file-checksum).

Untuk mengubah gim lebih dulu, [terapkan patch pada cakram GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) (bahasa Inggris). Apply dapat menyimpan hasilnya sebagai RVZ.
