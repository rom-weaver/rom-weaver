# Cara menerapkan patch xdelta ke ROM atau cakram

Terapkan patch xdelta ke ROM atau citra cakram dengan halaman [Apply](https://rom-weaver.com/apply-rom-patches) rom-weaver. Anda tidak perlu memasang xdelta; berkas tetap di perangkat Anda.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia, jadi nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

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
- Salinan ROM, citra cakram, atau trek persis yang disebut pembuat patch.
- Catatan pembuatnya: wilayah, revisi, tata letak citra, dan checksum bila diberikan.

## Terapkan patch xdelta

1. Buka [Apply](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM atau citra cakram dan patch di **Inputs**, atau pilih **Add files**.
3. Tunggu sampai **Checksumming** selesai. Jika diminta, pilih entri yang disebut pembuatnya.
4. [Periksa berkas sumber](apply-ips-patch-browser.md#periksa-rom-sendiri). Baris **Checks** di kartu patch menampilkan lingkaran centang atau **Ready, not checked**. Di tampilan **Simple**, kartu juga menampilkan **XDELTA** atau **VCDIFF**.
5. Pilih **Apply & download**, lalu simpan hasilnya.

Hasil unduhan diberi nama menurut berkas sumber dan patch, misalnya `game [hack].bin`. Berkas asli Anda tidak berubah.

## Periksa berkas sumber

Patch xdelta tidak memiliki checksum tetap untuk berkas yang diharapkannya, kecuali pembuatnya memakai opsi armor xdelta3. Apa yang dideteksinya bergantung pada cara pembuat membuatnya.

- Patch yang dibuat dengan opsi armor menyimpan digest BLAKE3 dari sumber. Sumber yang salah gagal dengan pesan `source file BLAKE3 mismatch`, dan **Apply & download** diblokir.
- Patch dengan checksum jendela mendeteksi sumber yang salah. Kartu menampilkan **This patch needs a different ROM** dengan pesan `target window checksum mismatch`, dan **Apply & download** diblokir.
- Patch tanpa keduanya diterapkan ke sumber yang salah tanpa peringatan.

Untuk patch tanpa armor, **Ready, not checked** berarti patch hanya diterapkan, jadi bandingkan checksum dari pembuatnya sendiri. Tambahkan sebagai pemeriksaan masukan di kartu patch, seperti pada [Periksa ROM sendiri](apply-ips-patch-browser.md#periksa-rom-sendiri). Berkas yang salah lalu gagal dalam pemeriksaan itu.

Setelah pemeriksaan gagal, [Memperbaiki galat checksum ROM](fix-checksum-errors.md) mencantumkan penyebabnya. Berkas baru yang dijatuhkan ke **Inputs** menggantikan berkas yang salah.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), patch berukuran 88 bita.
2. Tambahkan keduanya ke [Apply](https://rom-weaver.com/apply-rom-patches).
3. Bandingkan CRC32 di kartu ROM dengan `3e30b9b3`.
4. Pilih **Apply & download**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `888a122bc19f2146fb459420f99166b3649a7029`.

## Terapkan patch pada citra cakram

Untuk berkas dan format keluaran satu konsol, lihat cara patch gim [GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) dan [PS2](../../how-to/patch-ps2-games-browser.md) (bahasa Inggris). Untuk citra kartrid 3DS, lihat [Terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris).

Patch cakram cocok dengan satu tata letak citra yang persis. Tambahkan berkas yang disebut pembuatnya:

- `.iso` sendirian;
- cakram BIN/CUE dengan berkas `.cue` dan setiap trek `.bin`;
- CHD, RVZ, ZIP, atau 7z apa adanya, karena Apply mengekstraknya dulu.

Ekstensi `.bin` atau `.iso` tidak membuktikan tata letaknya, jadi bandingkan checksum pembuat dengan citra atau treknya, bukan dengan arsip di sekitarnya.

Keluaran citra cakram dimulai pada format cakram terkompresi, seperti **.chd**. [Pilih keluaran dan terapkan](apply-rom-patches.md) menjelaskan cara menyimpan berkas mentah. Cakram besar membutuhkan memori dan ruang penyimpanan kosong; [batas browser](../../explanation/local-first.md#what-this-costs-you) (bahasa Inggris) memberikan detailnya.

## Terkait

- [Terapkan patch pada cakram CHD terkompresi](../../tutorials/patch-compressed-disc.md) (bahasa Inggris): berlatih dengan cakram yang disediakan.
- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md): rilis yang menyertakan beberapa patch.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan xdelta Anda sendiri.
- [Perbandingan xdelta dan format lain](../../explanation/patch-formats.md#xdelta-and-vcdiff) (bahasa Inggris): apa yang disimpan xdelta.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md), dan [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
