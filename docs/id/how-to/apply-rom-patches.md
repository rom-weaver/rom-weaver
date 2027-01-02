# Patch ROM: BPS, IPS, UPS, xdelta

Terapkan patch terjemahan atau ROM hack ke salinan gim Anda dengan [penerap patch ROM online](https://rom-weaver.com/apply-rom-patches) gratis ini. Tanpa unggahan atau akun.

Belum punya gim siap pakai? Coba [latihan dengan berkas contoh](../../tutorials/first-patch.md) (bahasa Inggris), atau buka [latihan terpandu](https://rom-weaver.com/apply-rom-patches?guide=apply) lalu tekan **Gunakan berkas latihan** untuk memuat ROM homebrew dan dua patch.

<!-- START doctoc -->
## Table of contents

- [Yang Anda perlukan](#yang-anda-perlukan)
- [Terapkan patch dalam empat langkah](#terapkan-patch-dalam-empat-langkah)
- [Yang diperiksa setiap format](#yang-diperiksa-setiap-format)
- [Terapkan beberapa patch secara berurutan](#terapkan-beberapa-patch-secara-berurutan)
- [Pilih hasil keluaran](#pilih-hasil-keluaran)
- [Jika ROM tidak cocok](#jika-rom-tidak-cocok)
- [Uji hasilnya](#uji-hasilnya)

<!-- END doctoc -->

## Yang Anda perlukan

- **Patch:** berkas `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf`, atau [format lain yang didukung](../../reference/formats.md#patch-formats) (bahasa Inggris). Berkas ini hanya berisi perubahan, sehingga emulator tidak dapat menjalankannya. Anda bisa langsung memakainya meski masih di dalam ZIP.
- **Salinan ROM milik Anda sendiri dari rilis persis yang disebut pembuat patch**, dengan wilayah dan revisi yang sama.

Baca catatan pembuat patch sebelum memulai. Cari checksum (sidik jari digital berkas), apakah ROM memerlukan header copier (tambahan 512 bita pada sebagian dump kartrid), dan urutannya jika ada beberapa patch. Cocokkan checksum-nya, bukan nama berkasnya.

Untuk berkas dan format konsol tertentu, lihat cara patch gim [GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [NES](../../how-to/patch-nes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md), atau [PlayStation 1](../../how-to/patch-ps1-games-browser.md) (semuanya bahasa Inggris). Dump 3DS yang terenkripsi dan yang sudah didekripsi adalah berkas berbeda, sehingga patch untuk yang satu tidak berfungsi pada yang lain.

## Terapkan patch dalam empat langkah

1. Buka [Terapkan](https://rom-weaver.com/apply-rom-patches), lalu letakkan ROM dan patch ke **Masukan** atau pilih **Tambahkan berkas**. Folder, ZIP, 7z, atau RAR juga bisa dipakai; jika diminta, pilih berkas yang disebut pembuat patch.
2. Tunggu **Menghitung checksum** selesai dan baca **Properti** di kartu patch:
   - **Tanda centang:** pilih tanda centang untuk melihat apa yang cocok. Jika tertulis “The input matches what this patch produces”, patch akan membatalkannya—mulailah dari ROM yang bersih untuk mematch gim.
   - **Siap, belum diperiksa:** patch ini tidak bisa memeriksa sendiri; [bandingkan checksum dari pembuatnya](../../how-to/checksum-roms-browser.md) (bahasa Inggris) secara manual.
   - **Patch ini membutuhkan ROM yang berbeda:** [perbaiki ketidakcocokan](fix-checksum-errors.md) terlebih dahulu.
3. Pilih **Terapkan & unduh**. Anda mendapat berkas baru, dan berkas asli Anda tetap tidak berubah.
4. Jika **Mainkan** tersedia, pilih tombol itu untuk [menguji hasilnya](test-roms-in-browser.md#uji-hasil-terapkan).

Simpan salinan bersih Anda agar siap dipakai untuk versi patch berikutnya.

## Yang diperiksa setiap format

| Format | Pemeriksaan ROM asli |
| --- | --- |
| BPS dan UPS | Patch menyimpan CRC32 ROM yang benar, dan **Terapkan** membandingkannya untuk Anda |
| xdelta dan VCDIFF | Tergantung cara patch dibuat (armor atau checksum jendela); bandingkan juga checksum dari pembuatnya bila belum diperiksa |
| IPS dan IPS32 | Tidak ada; tambahkan checksum pembuatnya di **Properti** atau bandingkan di [Checksum berkas](https://rom-weaver.com/file-checksum) |
| PPF | Ukuran atau blok sampel sesuai versi; lihat [panduan PPF](../../how-to/apply-ppf-patch-browser.md) (bahasa Inggris) untuk pematch PPF online |

Dengan IPS atau xdelta tanpa armor, proses dapat selesai tanpa galat meskipun ROM-nya salah.

## Terapkan beberapa patch secara berurutan

Patch dijalankan dari atas ke bawah. Seret pegangan bernomor untuk mengubah urutan (pengguna keyboard dapat memfokuskannya dan mengikuti kontrol yang diumumkan), lalu ikuti urutan dari pembuat patch. Matikan patch opsional hanya dalam kombinasi yang sudah diuji, karena melewati patch dasar yang wajib dapat merusak patch berikutnya.

Atur **Berlaku untuk** di setiap patch untuk memilih targetnya: biarkan **Automatic** agar ROM Weaver mendeteksi berkas yang diharapkan, pilih **Original ROM** untuk sumber bersih, atau pilih **Previous patch's result** untuk hasil patch sebelumnya. Setelah mengubah urutan, masukan, atau sakelar, periksa **Properti** lagi—pemeriksaan masukan menunjukkan apa yang diharapkan sebelum berjalan, sedangkan pemeriksaan bawaan menunjukkan hasil satu patch saja.

## Pilih hasil keluaran

1. Di **Terapkan**, ketik nama berkas tanpa ekstensi; format akan menambahkannya.
2. Pertahankan format asli gim (seperti `.gba`), kecuali Anda memerlukan format cakram (**.chd**, **.bin/.cue**, **.gdi**, **.iso**, atau **Tidak ada** untuk CHD CD tak dikenal) atau arsip (**.zip** atau **.7z**).
3. Buka **Opsi** bila perlu untuk mengatur kompresi, **Output Header**, **Pisahkan BIN per trek**, atau tindakan setelah menambal (seperti **Buka Emulator setelah menambal**).
4. Pilih **Terapkan & unduh**, tunggu prosesnya, lalu simpan berkas baru.

## Jika ROM tidak cocok

Kartu patch menampilkan **Patch ini membutuhkan ROM yang berbeda** beserta nama ROM yang dibutuhkan dan memblokir proses. Penyebab yang paling umum adalah wilayah atau revisi berbeda, salinan yang sudah pernah dipatch, perbedaan header copier pada ROM kartrid, atau urutan patch yang salah.

Pilih **Pilih ROM lain** untuk menggantinya. **Tambal saja** melewati pemeriksaan setelah konfirmasi dan tidak memperbaiki ROM, sehingga gim mungkin tidak mau berjalan atau rusak di tengah permainan. Pengaturan **Hanya tambal ROM yang checksum-nya cocok** di **Pengaturan** aktif secara bawaan; mengaktifkan **Selalu tambal saja, untuk setiap patch. Anda dapat mengubahnya di Pengaturan.** akan menonaktifkannya. Jika kartu menampilkan **Patch file is damaged**, unduh ulang patch lalu buka menu **Tindakan patch** dan pilih **Ganti patch**.

[Memperbaiki galat checksum ROM](fix-checksum-errors.md) membahas setiap penyebab secara berurutan.

## Uji hasilnya

Pilih **Mainkan** untuk memainkan ROM hasilnya di browser, atau buka di emulator atau perangkat keras Anda. Uji bagian yang diubah patch—sampai ke layar judul saja belum membuktikan semuanya berfungsi.

[Panduan lengkap (bahasa Inggris)](../../how-to/apply-rom-patches.md) membahas penambahan cheat, patch Dreamcast DCP, penamaan paket audio MSU-1, cara membuka weave, dan pembuatan satu patch gabungan.
