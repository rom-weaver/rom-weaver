# Cara patch ROM online: BPS, IPS, UPS, xdelta

Terapkan patch terjemahan atau ROM hack langsung di browser dengan [penerap patch ROM online](https://rom-weaver.com/apply-rom-patches) ini. Gratis, tanpa akun, dan berkas Anda tidak diunggah.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Terapkan patch dalam empat langkah](#terapkan-patch-dalam-empat-langkah)
- [Yang Anda perlukan](#yang-anda-perlukan)
- [Yang diperiksa setiap format](#yang-diperiksa-setiap-format)
- [Terapkan beberapa patch secara berurutan](#terapkan-beberapa-patch-secara-berurutan)
- [Pilih hasil keluaran](#pilih-hasil-keluaran)
- [Jika ROM tidak cocok](#jika-rom-tidak-cocok)
- [Uji hasilnya](#uji-hasilnya)

<!-- END doctoc -->

## Terapkan patch dalam empat langkah

1. Buka [Apply](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM asli dan patch di **Inputs**, atau pilih **Add files**.
3. Tunggu sampai **Checksumming** selesai, lalu buka **Checks** di kartu patch.
4. Pilih **Apply & download**, lalu simpan ROM hasilnya.

ROM asli Anda tidak berubah. Berkas `.bps`, `.ips`, atau `.ups` adalah patch, bukan gim. Emulator hanya dapat membuka ROM yang dihasilkan setelah patch diterapkan.

Belum punya berkas? Buka [latihan terpandu](https://rom-weaver.com/apply-rom-patches?guide=apply), lalu tekan **Gunakan berkas latihan** untuk memuat ROM homebrew dan dua patch.

## Yang Anda perlukan

- **ROM asli:** salinan gim milik Anda sendiri, dengan versi yang persis disebutkan pembuat patch.
- **Patch:** berkas `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf`, atau [format lain yang didukung](../../reference/formats.md#patch-formats) (bahasa Inggris).

ZIP, 7z, atau RAR yang berisi salah satunya dapat langsung dipakai tanpa diekstrak dulu.

Baca catatan pembuat patch untuk mengetahui wilayah, revisi, checksum, dan apakah ROM harus memiliki header. Bandingkan checksum, bukan nama berkas.

Untuk berkas dan format konsol tertentu, lihat cara patch gim [GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md), atau [PlayStation 1](../../how-to/patch-ps1-games-browser.md) (semuanya bahasa Inggris). Dump 3DS yang terenkripsi dan yang sudah didekripsi adalah berkas berbeda. Jadi, patch untuk yang satu tidak berfungsi pada yang lain.

## Yang diperiksa setiap format

| Format | Pemeriksaan ROM asli |
| --- | --- |
| BPS dan UPS | Patch menyimpan CRC32 ROM yang benar, dan Apply membandingkannya untuk Anda |
| xdelta dan VCDIFF | Tergantung cara patch dibuat; bandingkan juga checksum dari pembuatnya |
| IPS dan IPS32 | Tidak ada; bandingkan checksum dari pembuatnya di [Checksum](https://rom-weaver.com/file-checksum) |
| PPF | Ukuran atau blok sampel sesuai versi; lihat [panduan PPF](../../how-to/apply-ppf-patch-browser.md) (bahasa Inggris) untuk pematch PPF online |

Dengan IPS, proses dapat selesai tanpa galat meskipun ROM-nya salah.

## Terapkan beberapa patch secara berurutan

Patch dijalankan dari atas ke bawah. Seret pegangan bernomor untuk mengubah urutan, dan ikuti urutan dari pembuat patch. Matikan patch yang tidak ingin disertakan.

Setelah mengubah urutan, buka **Checks** lagi. Sebuah patch bisa dibuat untuk ROM asli atau untuk hasil patch sebelumnya. Pilih dasarnya di **Applies to** pada setiap patch; **Automatic** menentukannya dari checksum.

## Pilih hasil keluaran

1. Di **Apply**, isi nama berkas tanpa ekstensi.
2. Pertahankan format asli ROM, kecuali Anda memerlukan **.zip**, **.7z**, atau format cakram terkompresi.
3. Pilih **Apply & download**.

## Jika ROM tidak cocok

Kartu patch menampilkan **This patch needs a different ROM** beserta nama ROM yang dibutuhkan, dan proses diblokir. Penyebab yang paling umum:

- wilayah atau revisi berbeda dari yang dipakai pembuat patch;
- ROM sudah pernah diberi patch lain;
- header copier berlebih atau hilang pada ROM Super Nintendo;
- urutan patch salah.

Pilih **Choose another ROM** untuk mengganti ROM-nya. **Patch it anyway** hanya melewati pemeriksaan dan tidak memperbaiki ROM. Gim mungkin tidak dapat dimulai atau rusak di tengah permainan. Pengaturan **Only patch ROMs whose checksum matches** di **Settings** aktif secara bawaan. Jika dimatikan, patch diterapkan tanpa berhenti. Jika kartu menampilkan **Patch file is damaged**, unduh ulang patch tersebut.

[Memperbaiki galat checksum](fix-checksum-errors.md) membahas setiap penyebab secara berurutan.

## Uji hasilnya

Pilih **Play it** untuk memainkan ROM hasilnya di browser, atau buka di emulator Anda. Uji bagian yang diubah patch: sampai ke layar judul belum membuktikan semuanya berfungsi.

[Panduan lengkap (bahasa Inggris)](../../how-to/apply-rom-patches.md) membahas cheat, patch Dreamcast, audio MSU-1, dan pembuatan satu patch gabungan.
