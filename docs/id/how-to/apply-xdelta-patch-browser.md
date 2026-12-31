# Terapkan patch xdelta ke ROM/cakram

Terapkan patch xdelta ke ROM atau citra cakram di halaman [Terapkan](https://rom-weaver.com/apply-rom-patches) rom-weaver. Tidak perlu memasang xdelta; berkas tetap di perangkat.

<!-- START doctoc -->
## Table of contents

- [Yang Anda perlukan](#yang-anda-perlukan)
- [Terapkan patch xdelta](#terapkan-patch-xdelta)
- [Periksa berkas sumber](#periksa-berkas-sumber)
- [Coba dengan berkas latihan](#coba-dengan-berkas-latihan)
- [Terapkan patch pada citra cakram](#terapkan-patch-pada-citra-cakram)
- [Terkait](#terkait)

<!-- END doctoc -->

## Yang Anda perlukan

- Patch: berkas `.xdelta`, `.delta`, `.dat`, atau `.vcdiff`. Berkas ini hanya berisi perubahan, bukan gim.
- Salinan ROM, citra cakram, atau trek persis milik Anda sendiri yang disebut pembuat patch.
- Catatan pembuatnya: wilayah, revisi, format cakram yang diharapkan (seperti `.iso` atau `.bin`/`.cue`), dan checksum (sidik jari berkas) bila diberikan.

## Terapkan patch xdelta

1. Buka [Terapkan](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM atau citra cakram dan patch ke **Masukan**, atau pilih **Tambahkan berkas**.
3. Tunggu sampai **Menghitung checksum** selesai. Jika diminta, pilih entri yang disebut pembuatnya.
4. [Periksa berkas sumber](#periksa-berkas-sumber). Baris **Info berkas** di kartu patch menampilkan tanda centang atau **Siap, belum diperiksa**. Di tampilan **Simple**, kartu juga menampilkan **XDELTA** atau **VCDIFF**.
5. Pilih **Terapkan & unduh**, lalu simpan hasilnya.

Hasil unduhan diberi nama menurut berkas sumber dan patch, misalnya `game [hack].bin`. Berkas asli Anda tidak berubah.

## Periksa berkas sumber

Sebagian patch xdelta menyimpan sidik jari berkas bawaan (disebut armor) atau pemeriksaan per bagian (disebut window checksum) untuk mendeteksi berkas sumber yang salah. Patch lain langsung diterapkan tanpa memeriksa. Yang terdeteksi oleh **Terapkan** bergantung pada cara pembuat membuat patch-nya.

- Patch yang dibuat dengan armor menyimpan checksum BLAKE3 dari berkas sumber. Sumber yang salah gagal dengan pesan `input checksum mismatch for blake3...`, dan **Terapkan & unduh** diblokir.
- Patch dengan window checksum memeriksa setiap bagian saat dijalankan. Sumber yang salah menampilkan **Patch ini membutuhkan ROM yang berbeda** dengan pesan `output checksum mismatch for adler32 at offset ...`, dan **Terapkan & unduh** diblokir.
- Patch tanpa keduanya diterapkan ke sumber yang salah tanpa peringatan.

Untuk patch tanpa armor, **Siap, belum diperiksa** berarti patch langsung diterapkan tanpa memeriksa sumber terlebih dahulu. Tambahkan checksum dari pembuatnya sebagai pemeriksaan masukan di kartu patch, seperti pada [Periksa ROM sendiri](apply-ips-patch-browser.md#periksa-rom-sendiri). Berkas yang salah lalu gagal dalam pemeriksaan itu.

Setelah pemeriksaan gagal, [Memperbaiki galat checksum ROM](fix-checksum-errors.md) mencantumkan penyebabnya. Berkas baru yang dijatuhkan ke **Masukan** menggantikan berkas yang salah.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), patch berukuran 88 bita.
2. Tambahkan keduanya ke [Terapkan](https://rom-weaver.com/apply-rom-patches).
3. Buka **Info berkas** di kartu patch. Di samping **Input: Original ROM (detected)** (atau **Input: Automatic detection**), buka **Add**, pilih **CRC32**, lalu tempel `3e30b9b3`. Cara ini membuat **Terapkan** memeriksa ROM sumber untuk Anda.
4. Pilih **Terapkan & unduh**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. Untuk memverifikasinya di [Checksum berkas](https://rom-weaver.com/file-checksum), tempel `888a122bc19f2146fb459420f99166b3649a7029` ke **Compare with an expected checksum**.

## Terapkan patch pada citra cakram

Berkas dan format keluaran berbeda menurut konsolnya. Lihat cara patch gim [GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) atau [PS2](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris). Untuk citra kartrid 3DS, lihat [Terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris).

Patch cakram mengharapkan satu format cakram yang persis. Tambahkan berkas yang disebut pembuatnya:

- `.iso` sendirian;
- cakram BIN/CUE dengan berkas `.cue` dan setiap trek `.bin`;
- CHD, RVZ, ZIP, atau 7z apa adanya, karena **Terapkan** mengekstraknya dulu.

Ekstensi `.bin` atau `.iso` saja tidak menjamin format cakramnya benar. Bandingkan checksum pembuat dengan citra cakram atau trek di dalamnya, bukan dengan arsip di sekitarnya.

Keluaran citra cakram dimulai pada format cakram terkompresi, seperti **.chd**. [Pilih hasil keluaran](apply-rom-patches.md#pilih-hasil-keluaran) menjelaskan cara menyimpan berkas mentah. Cakram besar membutuhkan memori dan ruang penyimpanan kosong; [batas browser](../../explanation/local-first.md#what-this-costs-you) (bahasa Inggris) memberikan detailnya.

## Terkait

- [Terapkan patch pada cakram CHD terkompresi](../../tutorials/patch-compressed-disc.md) (bahasa Inggris): berlatih dengan cakram yang disediakan.
- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md#terapkan-beberapa-patch-secara-berurutan): rilis yang menyertakan beberapa patch.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan xdelta Anda sendiri.
- [Perbandingan xdelta dan format lain](../../explanation/patch-formats.md#xdelta-and-vcdiff) (bahasa Inggris): apa yang disimpan xdelta.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md), dan [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
