# Cara menerapkan patch BPS ke ROM online

Terapkan patch BPS ke ROM dengan halaman [Apply](https://rom-weaver.com/apply-rom-patches) rom-weaver. Halaman ini memeriksa apakah ROM Anda sesuai. Berkas tetap di perangkat Anda.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Yang Anda perlukan](#yang-anda-perlukan)
- [Terapkan patch BPS](#terapkan-patch-bps)
- [Yang diperiksa patch BPS](#yang-diperiksa-patch-bps)
- [Jika pemeriksaan gagal](#jika-pemeriksaan-gagal)
- [Coba dengan berkas latihan](#coba-dengan-berkas-latihan)
- [Uji ROM hasil patch](#uji-rom-hasil-patch)
- [Terkait](#terkait)

<!-- END doctoc -->

## Yang Anda perlukan

- Patch `.bps`. Berkas ini hanya berisi perubahan, bukan gim.
- Salinan ROM Anda sendiri yang disebut pembuat patch, dengan wilayah dan revisi yang sama.

ZIP atau 7z yang berisi salah satunya dapat langsung dipakai tanpa diekstrak dulu.

## Terapkan patch BPS

1. Buka [Apply](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM dan berkas `.bps` di **Inputs**, atau pilih **Add files**.
3. Tunggu sampai **Checksumming** selesai.
4. Baca baris **Checks** di kartu patch. Baris itu harus menampilkan tanda centang. Di tampilan **Simple**, kartu juga menampilkan **BPS**.
5. Pilih **Apply & download**, lalu simpan ROM hasilnya.

Hasil unduhan diberi nama menurut ROM dan patch, misalnya `game [hack].sfc`. ROM asli Anda tidak berubah. [Pilih keluaran dan terapkan](apply-rom-patches.md) membahas nama berkas, keluaran ZIP atau 7z, dan opsi lainnya.

## Yang diperiksa patch BPS

Patch BPS menyimpan tiga checksum CRC32, dan Apply membandingkan masing-masing untuk Anda.

| Checksum yang disimpan | Apa yang dibuktikan bila cocok |
| --- | --- |
| Berkas patch | Berkas `.bps` lengkap dan tidak rusak |
| ROM sumber, beserta ukurannya | ROM Anda adalah ROM yang dipatch oleh pembuatnya |
| ROM hasil patch, beserta ukurannya | Hasilnya adalah hasil yang dibuat pembuatnya |

Buka **Checks** di kartu patch untuk melihat nilainya. **Input** mencantumkan nilai ROM sumber, dan **Patch result** mencantumkan nilai ROM hasil patch. Tanda centang berarti ROM Anda cocok dengan nilai masukan.

Apply membandingkan ROM hasil patch terakhir, lalu berhenti dengan galat jika berbeda.

## Jika pemeriksaan gagal

Dengan ROM yang salah, kartu patch menampilkan **This patch needs a different ROM**. Kartu itu menyebut ROM yang dibutuhkan dan ROM yang Anda tambahkan. **Apply & download** tetap diblokir. Untuk membandingkan nilainya sendiri, buka **Checks** di kartu ROM: **Computed** adalah ROM Anda, dan **Expected** adalah yang diminta patch.

Penyebab yang umum adalah wilayah atau revisi yang salah, atau salinan yang sudah dipatch. Ketuk **Choose another ROM** dan pilih ROM yang benar; ROM itu menggantikan yang salah. [Memperbaiki galat checksum ROM](fix-checksum-errors.md) membahas setiap penyebab secara berurutan.

**Patch it anyway** melewati pemeriksaan. Itu tidak memperbaiki ROM, jadi hasilnya mungkin tidak berfungsi. Aktifkan **Always patch anyway** sebelum mengonfirmasi untuk melewatinya pada semua patch. Untuk memeriksa lagi, aktifkan **Only patch ROMs whose checksum matches** di **Settings**.

Jika kartu menampilkan **Patch file is damaged**, unduh patch lagi. Lalu buka menu **Patch actions** di kartu dan pilih **Replace patch**. Apply tidak dapat memeriksa ROM dengan patch yang rusak.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), patch berukuran 34 bita.
2. Tambahkan keduanya ke [Apply](https://rom-weaver.com/apply-rom-patches).
3. Baca baris **Checks**. Baris itu menampilkan tanda centang: patch mengharapkan CRC32 `3e30b9b3`, dan ROM memilikinya.
4. Pilih **Apply & download**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `888a122bc19f2146fb459420f99166b3649a7029`.

## Uji ROM hasil patch

Setelah Apply selesai, pilih **Play it** untuk memainkan hasilnya di browser. [Menguji hasil Apply](test-roms-in-browser.md) menjelaskan apa yang dibuktikan dan tidak dibuktikan oleh pengujian itu.

## Terkait

- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md): hack yang menyertakan beberapa patch.
- [Ubah BPS ke IPS](../../how-to/convert-patch-format-browser.md) (bahasa Inggris): bila alat lain membutuhkan format berbeda.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan BPS Anda sendiri.
- [Perbandingan BPS dan format lain](../../explanation/patch-formats.md#bps) (bahasa Inggris): alasan BPS menyimpan checksum.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris), dan [xdelta](apply-xdelta-patch-browser.md). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
