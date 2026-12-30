# Cara memperbaiki galat checksum ROM

Perbaiki Source ROM checksum mismatch (RomPatcher.js) atau target window checksum mismatch (xdelta): cocokkan CRC32 yang diharapkan atau header.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Apa arti peringatannya?](#apa-arti-peringatannya)
- [Temukan ROM yang diharapkan patch](#temukan-rom-yang-diharapkan-patch)
- [Pesan mana yang ketat?](#pesan-mana-yang-ketat)
- [Periksa penyebab ini secara berurutan](#periksa-penyebab-ini-secara-berurutan)
- [Wilayah atau revisi yang salah](#wilayah-atau-revisi-yang-salah)
- [Berkas yang salah di dalam arsip](#berkas-yang-salah-di-dalam-arsip)
- [Perbedaan header kartrid](#perbedaan-header-kartrid)
- [Urutan bita Nintendo 64](#urutan-bita-nintendo-64)
- [Urutan patch yang salah](#urutan-patch-yang-salah)
- [Berkas yang sudah diubah](#berkas-yang-sudah-diubah)

<!-- END doctoc -->

## Apa arti peringatannya?

Apply melaporkannya sebagai **This patch needs a different ROM** dan menyebut ROM yang dibutuhkan bila basis datanya mencantumkannya. Pematch lain memakai kata berbeda: RomPatcher.js menampilkan `Source ROM checksum mismatch`, dan xdelta3 menampilkan `target window checksum mismatch`. Masing-masing biasanya menandakan berkas awal yang salah.

Bita yang diperiksa berbeda dari berkas yang diharapkan. Bandingkan algoritme yang sama di [Checksum](https://rom-weaver.com/file-checksum). BPS dan UPS membawa pemeriksaan; untuk IPS, gunakan catatan pembuatnya. [Checksum versus nama berkas](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (bahasa Inggris) menjelaskan bukti yang ada.

## Temukan ROM yang diharapkan patch

Patch BPS atau UPS mencatat CRC32 ROM yang dipakai untuk membuatnya. Cari nilai itu untuk mengetahui rilis yang Anda perlukan.

1. Buka [Apply](https://rom-weaver.com/apply-rom-patches) dan tambahkan ROM dan patch Anda.
2. Buka **Checks** di kartu ROM, atau **Input** di bawah **Checks** pada kartu patch. Bandingkan CRC32 **Expected** dengan CRC32 **Computed** milik ROM Anda.
3. Buka halaman [Identify](https://rom-weaver.com/identify-rom) yang baru.
4. Tempel CRC32 yang diharapkan ke **Identify by checksum or game name**, lalu pilih rilisnya.
5. Kembali ke [Apply](https://rom-weaver.com/apply-rom-patches), ketuk **Choose another ROM** di kartu patch, lalu pilih salinan Anda sendiri dari rilis itu. ROM itu menggantikan ROM yang salah.

Misalnya, Identify menyebut CRC32 `DD88761C` sebagai `Pokemon - Fire Red Version (U) (V1.0) [!]` dan `84EE4776` sebagai `Pokemon - Fire Red Version (U) (V1.1) [!]`. Patch yang dibuat untuk satu versi gagal pada versi lainnya.

Untuk IPS, xdelta, dan format lain, ambil checksum yang diharapkan dari catatan pembuatnya. [Cari checksum ROM](../../how-to/search-rom-checksums-browser.md) (bahasa Inggris) membahas pencarian berdasarkan CRC32, MD5, atau SHA-1.

## Pesan mana yang ketat?

Buka **Checks** di kartun kartu. Nama berkas yang berbeda bersifat saran bila ukuran dan checksum cocok. Ukuran atau checksum yang berbeda perlu diselidiki.

Apply berhenti pada perbedaan selama **Only patch ROMs whose checksum matches** aktif di **Settings**, yang merupakan bawaan. Untuk mematch sekali saja meski berbeda, pilih **Patch it anyway** di kartu lalu konfirmasi. **Always patch anyway, for every patch** dalam konfirmasi itu akan menonaktifkan pengaturan tersebut.

## Periksa penyebab ini secara berurutan

1. Pastikan wilayah, revisi, keadaan header, algoritme checksum, tata letak cakram, dan urutan patch dari pembuatnya. Tanyakan detail yang belum ada.
2. Pilih Original yang bersih. Gunakan [Identify](https://rom-weaver.com/identify-rom) untuk sumber yang tidak dikenal.
3. Bandingkan checksum ROM atau trek hasil ekstraksi, bukan hash kontainer ZIP, RVZ, atau CHD.
4. Periksa penyebab yang sesuai di bawah; ubah satu hal setiap kali.

## Wilayah atau revisi yang salah

Gunakan rilis yang didokumentasikan. Nama berkas atau layar judul yang mirip tidak dapat membuktikan bita yang sama di antara wilayah atau revisi.

## Berkas yang salah di dalam arsip

Beralihlah ke **Detailed**, lalu buka **Files** di kartu ROM. Pilih ROM atau trek yang diharapkan, bukan sekadar BIN terbesar. Simpan lembar CUE atau GDI bersama trek pendampingnya. Hapus dan tambahkan ulang arsipnya untuk memperbaiki pilihan.

## Perbedaan header kartrid

Header copier, sering berukuran 512 bita, menggeser offset dan checksum. Pertahankan penanganan otomatis kecuali diinstruksikan sebaliknya. Periksa kontrol header di kartu patch dan **Output Header** di bawah **Apply** → **Options** untuk unduhan. rom-weaver memeriksa bentuk ber-header dan tanpa header bila bukti patch mengizinkan. Penanganan masukan dan header keluaran yang diunduh adalah pilihan yang terpisah.

## Urutan bita Nintendo 64

`.z64`, `.v64`, dan `.n64` umumnya memakai urutan bita yang berbeda. Penanganan otomatis mencoba urutan yang dibuktikan oleh checksum dan memulihkan urutan masukan pada keluaran. Ekstensi saja bukan bukti.

## Urutan patch yang salah

Jika patch pertama lolos tetapi patch berikutnya gagal, periksa **Applies to** dan **Checks** pada setiap patch. Patch yang bergantung harus mengikuti hasil yang diharapkannya; **Original ROM** membaca sumber yang bersih. Pulihkan urutan dan sakelar wajib dari pembuatnya. Gunakan hanya kombinasi opsional yang sudah teruji.

## Berkas yang sudah diubah

Kembali ke salinan yang bersih kecuali rilisnya secara eksplisit meminta masukan bertahap. Berkas yang sudah dipatch, dilatih, dipotong, atau diedit masih dapat menyala meski bitanya salah. Bila perlu, ulangi proses dumping yang sah.

Setelah pemeriksaan cocok, kembali ke [Apply](https://rom-weaver.com/apply-rom-patches). Lihat [mengapa memaksa melewati perbedaan itu berisiko](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) atau [validasi CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (bahasa Inggris) untuk diagnostik lebih lanjut.
