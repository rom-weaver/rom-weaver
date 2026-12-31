# Terapkan patch IPS ke ROM online

Terapkan patch IPS ke ROM online di halaman [Terapkan](https://rom-weaver.com/apply-rom-patches) rom-weaver. IPS tidak mengenali ROM yang diharapkan, jadi periksa ROM dulu.

Berkas tetap di perangkat Anda.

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
- Salinan ROM milik Anda sendiri yang disebut pembuat patch.
- Catatan pembuatnya: wilayah, revisi, apakah ROM memerlukan header copier tambahan 512 bita, dan checksum (sidik jari berkas) bila diberikan.

ZIP atau 7z yang berisi salah satunya dapat langsung dipakai tanpa diekstrak dulu.

## Terapkan patch IPS

1. Buka [Terapkan](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM dan berkas `.ips` ke **Masukan**, atau pilih **Tambahkan berkas**.
3. Tunggu sampai **Menghitung checksum** selesai.
4. [Periksa ROM sendiri](#periksa-rom-sendiri). Baris **Pemeriksaan** di kartu patch menampilkan **Siap, belum diperiksa** untuk ROM apa pun, karena patch tidak menyimpan checksum untuk dibandingkan. Di tampilan **Simple**, kartu juga menampilkan **IPS**.
5. Pilih **Terapkan & unduh**, lalu simpan ROM hasilnya.

Hasil unduhan diberi nama menurut ROM dan patch, misalnya `game [hack].sfc`. ROM asli Anda tetap tidak berubah. [Pilih hasil keluaran](apply-rom-patches.md#pilih-hasil-keluaran) membahas nama berkas, keluaran ZIP atau 7z, dan opsi lainnya.

## Periksa ROM sendiri

Patch IPS tidak menyimpan checksum ROM, hasil, maupun dirinya sendiri. **Terapkan** mematch ROM yang salah tanpa peringatan. Unduhan yang selesai tidak membuktikan bahwa ROM-nya benar.

Bila pembuat memberikan CRC32, MD5, atau SHA-1, biarkan **Terapkan** membandingkannya:

1. Buka **Pemeriksaan** di kartu patch.
2. Di samping **Input: Original ROM (detected)** (atau **Input: Automatic detection**), buka **Add** dan pilih jenis checksum.
3. Tempel nilai dari pembuat lalu tekan Enter.

ROM yang benar menampilkan **Cocok dengan ROM**. ROM yang salah menampilkan **Patch ini membutuhkan ROM yang berbeda** dan memblokir **Terapkan & unduh**. [Memperbaiki galat checksum ROM](fix-checksum-errors.md) mencantumkan penyebabnya; ROM baru yang dijatuhkan ke **Masukan** menggantikan ROM yang salah.

Bila pembuat tidak memberikan checksum, cocokkan wilayah dan revisi dari catatannya. Lalu [uji hasilnya](#uji-rom-hasil-patch) sebelum mengandalkannya.

## Header dan patch IPS

Sebagian dump kartrid diawali header copier (tambahan 512 bita yang ditambahkan oleh perangkat cadangan lama). Header itu menggeser setiap posisi tempat patch IPS menulis.

rom-weaver membaca patch untuk mencari petunjuk tentang bentuk header yang diharapkannya. Petunjuk bukan bukti. Pertahankan pilihan otomatis di **ROM header** kecuali pembuat menyatakan lain; [Perbedaan header kartrid](fix-checksum-errors.md#perbedaan-header-kartrid) membahas kontrolnya.

## IPS32 dan ROM besar

Patch IPS tidak dapat memulai perubahan pada atau melewati 16 MiB. Patch untuk berkas yang lebih besar memakai IPS32 dengan ekstensi `.ips32`. Langkah di atas berlaku untuk keduanya.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), patch berukuran 18 bita.
2. Tambahkan keduanya ke [Terapkan](https://rom-weaver.com/apply-rom-patches).
3. Buka **Pemeriksaan** di kartu patch. Di samping **Input: Original ROM (detected)** (atau **Input: Automatic detection**), buka **Add**, pilih **CRC32**, lalu tempel `3e30b9b3`. Patch IPS tidak dapat memeriksanya untuk Anda, jadi cara ini membuat **Terapkan** memeriksanya.
4. Pilih **Terapkan & unduh**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. Untuk memverifikasinya di [Checksum berkas](https://rom-weaver.com/file-checksum), tempel `888a122bc19f2146fb459420f99166b3649a7029` ke **Compare with an expected checksum**.

## Uji ROM hasil patch

Setelah **Terapkan** selesai, pilih **Mainkan** untuk memainkan hasilnya di browser. [Uji hasil Terapkan](test-roms-in-browser.md#uji-hasil-terapkan) menjelaskan apa yang dibuktikan dan tidak dibuktikan oleh pengujian itu.

## Terkait

- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md#terapkan-beberapa-patch-secara-berurutan): hack yang menyertakan beberapa patch.
- [Ubah IPS ke BPS](../../how-to/convert-patch-format-browser.md) (bahasa Inggris): tambahkan checksum ke patch yang Anda terbitkan.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan IPS Anda sendiri.
- [Perbandingan IPS dan format lain](../../explanation/patch-formats.md#ips-and-ips32) (bahasa Inggris): alasan IPS tidak memiliki pemeriksaan.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris), dan [xdelta](apply-xdelta-patch-browser.md). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
