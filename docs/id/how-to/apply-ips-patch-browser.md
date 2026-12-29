# Cara menerapkan patch IPS ke ROM online

Terapkan patch IPS ke ROM online dengan halaman [Apply](https://rom-weaver.com/apply-rom-patches) rom-weaver. Karena IPS tidak mengenali ROM yang diharapkan, periksa ROM terlebih dahulu.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Yang Anda perlukan](#yang-anda-perlukan)
- [Terapkan patch IPS](#terapkan-patch-ips)
- [Periksa ROM sendiri](#periksa-rom-sendiri)
- [Header dan patch IPS](#header-dan-patch-ips)
- [IPS32 dan ROM besar](#ips32-dan-rom-besar)
- [Coba dengan berkas latihan](#coba-dengan-berkas-latihan)
- [Uji ROM hasil patch](#uji-rom-hasil-patch)
- [Terkait](#terkait)

<!-- END doctoc -->

## Yang Anda perlukan

- Patch `.ips` atau `.ips32`. Berkas ini hanya berisi perubahan, bukan gim.
- Salinan ROM Anda sendiri yang disebut pembuat patch.
- Catatan pembuatnya: wilayah, revisi, keadaan header, dan checksum bila diberikan.

ZIP atau 7z yang berisi salah satunya dapat langsung dipakai tanpa diekstrak dulu.

## Terapkan patch IPS

1. Buka [Apply](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM dan berkas `.ips` di **Inputs**, atau pilih **Add files**.
3. Tunggu sampai **Checksumming** selesai.
4. [Periksa ROM sendiri](#periksa-rom-sendiri). Baris **Checks** di kartu patch menampilkan **Ready, not checked** untuk ROM apa pun, karena patch tidak menyimpan checksum untuk dibandingkan. Di tampilan **Simple**, kartu juga menampilkan **IPS**.
5. Pilih **Apply & download**, lalu simpan ROM hasilnya.

Hasil unduhan diberi nama menurut ROM dan patch, misalnya `game [hack].sfc`. ROM asli Anda tidak berubah. [Pilih keluaran dan terapkan](apply-rom-patches.md) membahas nama berkas, keluaran ZIP atau 7z, dan opsi lainnya.

## Periksa ROM sendiri

Patch IPS tidak menyimpan checksum ROM, hasil, maupun dirinya sendiri. Apply mematch ROM yang salah tanpa peringatan. Unduhan yang selesai tidak membuktikan bahwa ROM-nya benar.

Bila pembuat memberikan CRC32, MD5, atau SHA-1, biarkan Apply membandingkannya:

1. Buka **Checks** di kartu patch.
2. Di samping **Input**, buka **Add** dan pilih jenis checksum.
3. Tempel nilai dari pembuat lalu tekan Enter.

ROM yang benar menampilkan **Matches the ROM**. ROM yang salah menampilkan **This patch needs a different ROM** dan memblokir **Apply & download**. [Memperbaiki galat checksum ROM](fix-checksum-errors.md) mencantumkan penyebabnya; ROM baru yang dijatuhkan ke **Inputs** menggantikan ROM yang salah.

Bila pembuat tidak memberikan checksum, cocokkan wilayah dan revisi dari catatannya. Lalu [uji hasilnya](#uji-rom-hasil-patch) sebelum mengandalkannya.

## Header dan patch IPS

Sebagian dump kartrid diawali header copier, sering berukuran 512 bita. Header itu menggeser setiap posisi tempat patch IPS menulis.

rom-weaver membaca patch untuk mencari petunjuk tentang bentuk header yang diharapkannya. Petunjuk bukan bukti. Pertahankan pilihan otomatis kecuali pembuat menyatakan lain; [Perbedaan header kartrid](fix-checksum-errors.md#perbedaan-header-kartrid) membahas kontrolnya.

## IPS32 dan ROM besar

Patch IPS tidak dapat memulai perubahan pada atau melewati 16 MiB. Patch untuk berkas yang lebih besar memakai IPS32 dengan ekstensi `.ips32`. Langkah di atas berlaku untuk keduanya.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), patch berukuran 18 bita.
2. Tambahkan keduanya ke [Apply](https://rom-weaver.com/apply-rom-patches).
3. Bandingkan CRC32 di kartu ROM dengan `3e30b9b3` sendiri. Patch IPS tidak dapat memeriksanya untuk Anda.
4. Pilih **Apply & download**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `888a122bc19f2146fb459420f99166b3649a7029`.

## Uji ROM hasil patch

Setelah Apply selesai, pilih **Play it** untuk memainkan hasilnya di browser. [Menguji hasil Apply](test-roms-in-browser.md) menjelaskan apa yang dibuktikan dan tidak dibuktikan oleh pengujian itu.

## Terkait

- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md): hack yang menyertakan beberapa patch.
- [Ubah IPS ke BPS](../../how-to/convert-patch-format-browser.md) (bahasa Inggris): tambahkan checksum ke patch yang Anda terbitkan.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan IPS Anda sendiri.
- [Perbandingan IPS dan format lain](../../explanation/patch-formats.md#ips-and-ips32) (bahasa Inggris): alasan IPS tidak memiliki pemeriksaan.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris), dan [xdelta](apply-xdelta-patch-browser.md). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
