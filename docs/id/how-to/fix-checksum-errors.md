# Perbaiki galat checksum ROM sumber

Perbaiki galat ketidakcocokan checksum saat ROM Anda bukan versi persis yang diharapkan patch, misalnya salah revisi atau memiliki header tambahan.

Contohnya adalah versi v1.0 alih-alih v1.1 (seperti Pokémon FireRed) atau berkas dengan header copier tambahan (512 bita yang ditambahkan oleh dumper kartrid lama), yang memicu `Source ROM checksum mismatch` (RomPatcher.js), `target window checksum mismatch` (xdelta), atau **Patch ini membutuhkan ROM yang berbeda** di rom-weaver. Temukan penyebabnya, lalu pilih ROM yang tepat; **Tambal saja** hanya melewati pemeriksaan tanpa memperbaiki ROM.

<!-- START doctoc -->
## Table of contents

- [Apa arti peringatannya?](#apa-arti-peringatannya)
- [Temukan ROM yang diharapkan patch](#temukan-rom-yang-diharapkan-patch)
- [Peringatan mana yang bisa diabaikan?](#peringatan-mana-yang-bisa-diabaikan)
- [Periksa penyebab ini secara berurutan](#periksa-penyebab-ini-secara-berurutan)
- [Wilayah atau revisi yang salah](#wilayah-atau-revisi-yang-salah)
- [Berkas yang salah di dalam arsip](#berkas-yang-salah-di-dalam-arsip)
- [Perbedaan header kartrid](#perbedaan-header-kartrid)
- [Urutan bita Nintendo 64](#urutan-bita-nintendo-64)
- [Urutan patch yang salah](#urutan-patch-yang-salah)
- [Berkas yang sudah diubah](#berkas-yang-sudah-diubah)

<!-- END doctoc -->

## Apa arti peringatannya?

**Terapkan** melaporkannya sebagai **Patch ini membutuhkan ROM yang berbeda** dan menyebut ROM yang dibutuhkan bila basis datanya mencantumkannya. Pematch lain memakai kata berbeda: RomPatcher.js menampilkan `Source ROM checksum mismatch`, dan xdelta3 menampilkan `target window checksum mismatch`. Masing-masing biasanya menandakan berkas awal yang salah.

Isi ROM Anda tidak cocok dengan yang diharapkan patch. Pastikan Anda membandingkan jenis checksum yang sama (seperti CRC32, MD5, atau SHA-1) di [Checksum berkas](https://rom-weaver.com/file-checksum). Patch BPS dan UPS menyimpan pemeriksaan di dalamnya; untuk IPS, gunakan catatan pembuatnya. [Checksum versus nama berkas](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (bahasa Inggris) menjelaskan alasannya.

## Temukan ROM yang diharapkan patch

Patch BPS atau UPS mencatat CRC32 dari ROM yang dipakai untuk membuatnya. Cari nilai itu untuk mengetahui rilis yang Anda perlukan.

1. Buka [Terapkan](https://rom-weaver.com/apply-rom-patches) dan tambahkan ROM dan patch Anda.
2. Buka **Pemeriksaan** di kartu ROM, atau **Masukan** di bawah **Pemeriksaan** pada kartu patch. Bandingkan CRC32 **Diharapkan** dengan CRC32 **Dihitung** milik ROM Anda.
3. Buka halaman [Kenali](https://rom-weaver.com/identify-rom) yang baru.
4. Tempel CRC32 yang diharapkan ke **Identify by checksum or game name**, lalu pilih rilisnya.
5. Kembali ke [Terapkan](https://rom-weaver.com/apply-rom-patches), ketuk **Pilih ROM lain** di kartu patch, lalu pilih salinan Anda sendiri dari rilis itu. ROM itu menggantikan ROM yang salah.

Misalnya, **Kenali** menyebut CRC32 `DD88761C` sebagai `Pokemon - Fire Red Version (U) (V1.0) [!]` dan `84EE4776` sebagai `Pokemon - Fire Red Version (U) (V1.1) [!]`. Patch yang dibuat dari satu versi gagal pada versi lainnya.

Untuk IPS, xdelta, dan format lain, ambil checksum yang diharapkan dari catatan pembuatnya. [Cari checksum ROM](../../how-to/search-rom-checksums-browser.md) (bahasa Inggris) membahas pencarian berdasarkan CRC32, MD5, atau SHA-1.

## Peringatan mana yang bisa diabaikan?

Buka **Pemeriksaan** di kartu ROM dan kartu patch. Anda dapat mengabaikan nama berkas yang berbeda bila ukuran berkas dan checksum-nya cocok. Ukuran atau checksum yang berbeda berarti berkasnya sendiri memang berbeda.

**Terapkan** berhenti pada perbedaan selama **Hanya tambal ROM yang checksum-nya cocok** aktif di **Pengaturan** (aktif secara bawaan). Untuk mematch sekali saja meski berbeda, pilih **Tambal saja** di kartu lalu konfirmasi. Aktifkan **Selalu tambal saja, untuk setiap patch. Anda dapat mengubahnya di Pengaturan.** di dialog tersebut untuk menonaktifkan pengaturannya.

## Periksa penyebab ini secara berurutan

1. Pastikan catatan pembuatnya: wilayah, revisi, apakah header copier diperlukan, jenis checksum (CRC32, MD5, atau SHA-1), format cakram, dan urutan patch.
2. Mulailah dengan salinan gim yang bersih dan belum diubah. Gunakan [Kenali](https://rom-weaver.com/identify-rom) jika Anda tidak yakin versi mana yang Anda miliki.
3. Bandingkan checksum ROM atau trek cakram di dalam `.zip`, `.rvz`, atau `.chd`, bukan berkas arsipnya itu sendiri.
4. Periksa setiap penyebab di bawah secara berurutan, dengan mengubah satu hal setiap kali.

## Wilayah atau revisi yang salah

Gunakan rilis yang didokumentasikan. Nama berkas atau layar judul yang mirip tidak dapat membuktikan bita yang sama di antara wilayah atau revisi.

## Berkas yang salah di dalam arsip

Beralihlah ke **Detailed**, lalu buka **Berkas** di kartu ROM untuk melihat berkas mana di dalam arsip Anda yang dipilih. Untuk memilih ROM atau trek lain (bukan sekadar `.bin` terbesar), hapus dan tambahkan ulang arsipnya lalu pilih entri yang tepat saat diminta. Simpan lembar `.cue` atau `.gdi` bersama semua berkas treknya.

## Perbedaan header kartrid

Header copier (tambahan 512 bita di awal berkas yang ditambahkan oleh perangkat cadangan kartrid lama) menggeser setiap posisi bita dan mengubah checksum. Pertahankan pilihan otomatis di **ROM header** pada kartu patch kecuali pembuat menyatakan sebaliknya. Gunakan **Output Header** di bawah **Terapkan** → **Opsi** untuk mengatur apakah ROM yang diunduh tetap menyertakan atau menghapus header tersebut. Penanganan masukan dan header keluaran adalah pilihan yang terpisah.

## Urutan bita Nintendo 64

Berkas `.z64`, `.v64`, dan `.n64` umumnya memakai urutan bita yang berbeda (cara dumper N64 menyusun data gim yang sama). Penanganan otomatis mencoba urutan bita yang cocok dengan checksum dan memulihkan urutan masukan Anda saat menyimpan. Ekstensi berkas saja tidak membuktikan urutan bitanya.

## Urutan patch yang salah

Patch pertama mungkin lolos sementara patch berikutnya gagal. Lalu periksa **Berlaku untuk** dan **Pemeriksaan** pada setiap patch. Patch yang bergantung harus mengikuti hasil yang diharapkannya; **Original ROM** membaca sumber yang bersih. Pulihkan urutan dan sakelar wajib dari pembuatnya. Gunakan hanya kombinasi opsional yang sudah teruji.

## Berkas yang sudah diubah

Kembali ke salinan gim yang belum diubah kecuali pembuat menyatakan untuk mematch di atas patch sebelumnya. Berkas yang sudah dipatch, dump yang diubah trainer, berkas yang dipangkas (padding kosongnya dibuang), atau salinan yang sudah diedit masih dapat menyala meski bitanya berbeda. Bila perlu, dump ulang salinan gim Anda.

Setelah pemeriksaan cocok, kembali ke [Terapkan](https://rom-weaver.com/apply-rom-patches). Lihat [mengapa memaksa melewati perbedaan itu berisiko](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) atau [validasi CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) (bahasa Inggris) untuk diagnostik lebih lanjut.
