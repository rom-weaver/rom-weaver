# Terapkan patch BPS ke ROM online

Terapkan patch BPS ke ROM online di halaman [Terapkan](https://rom-weaver.com/apply-rom-patches) rom-weaver yang memeriksa kecocokan ROM. Berkas tetap di perangkat Anda.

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
- Salinan ROM milik Anda sendiri yang disebut pembuat patch, dengan wilayah dan revisi yang sama.

ZIP atau 7z yang berisi salah satunya dapat langsung dipakai tanpa diekstrak dulu.

## Terapkan patch BPS

1. Buka [Terapkan](https://rom-weaver.com/apply-rom-patches).
2. Letakkan ROM dan berkas `.bps` ke **Masukan**, atau pilih **Tambahkan berkas**.
3. Tunggu sampai **Menghitung checksum** selesai.
4. Baca baris **Info berkas** di kartu patch. Baris itu harus menampilkan tanda centang. Di tampilan **Simple**, kartu juga menampilkan **BPS**.
5. Pilih **Terapkan & unduh**, lalu simpan ROM hasilnya.

Hasil unduhan diberi nama menurut ROM dan patch, misalnya `game [hack].sfc`. ROM asli Anda tetap tidak berubah. [Pilih hasil keluaran](apply-rom-patches.md#pilih-hasil-keluaran) membahas nama berkas, keluaran ZIP atau 7z, dan opsi lainnya.

## Yang diperiksa patch BPS

Patch BPS menyimpan tiga checksum CRC32 (sidik jari digital singkat dari berkas), dan **Terapkan** membandingkan masing-masing untuk Anda.

| Checksum yang disimpan | Apa yang dibuktikan bila cocok |
| --- | --- |
| Berkas patch | Berkas `.bps` lengkap dan tidak rusak |
| ROM sumber, beserta ukurannya | ROM Anda adalah ROM yang dipatch oleh pembuatnya |
| ROM hasil patch, beserta ukurannya | Hasilnya adalah hasil yang dibuat pembuatnya |

Buka **Info berkas** di kartu patch untuk melihat nilainya. **Masukan** mencantumkan nilai ROM sumber, dan **Hasil patch** mencantumkan nilai ROM hasil patch. Tanda centang berarti ROM Anda cocok dengan nilai masukan.

**Terapkan** membandingkan ROM hasil patch terakhir, lalu berhenti dengan galat jika berbeda.

## Jika pemeriksaan gagal

Dengan ROM yang salah, kartu patch menampilkan **Patch ini membutuhkan ROM yang berbeda**. Kartu itu menyebut ROM yang dibutuhkan dan ROM yang Anda tambahkan. **Terapkan & unduh** tetap diblokir. Untuk membandingkan nilainya sendiri, buka **Info berkas** di kartu ROM. **Dihitung** adalah ROM Anda; **Diharapkan** adalah yang diminta patch.

Penyebab yang umum adalah wilayah atau revisi yang salah, atau salinan yang sudah dipatch. Ketuk **Pilih ROM lain** dan pilih ROM yang benar; ROM itu menggantikan yang salah. [Memperbaiki galat checksum ROM](fix-checksum-errors.md) membahas setiap penyebab secara berurutan.

**Tambal saja** melewati pemeriksaan. Ini tidak memperbaiki ROM, jadi hasilnya mungkin tidak berfungsi. Aktifkan **Selalu tambal saja, untuk setiap patch. Anda dapat mengubahnya di Pengaturan.** sebelum mengonfirmasi untuk melewatinya pada semua patch. Untuk memeriksa lagi, aktifkan **Hanya tambal ROM yang checksum-nya cocok** di **Pengaturan**.

Jika kartu menampilkan **Patch file is damaged**, unduh patch lagi. Lalu buka menu **Tindakan patch** di kartu dan pilih **Ganti patch**. **Terapkan** tidak dapat memeriksa ROM dengan patch yang rusak.

## Coba dengan berkas latihan

1. Simpan [hello-world.nes](https://rom-weaver.com/hello-world.nes), ROM homebrew kecil, dan [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), patch berukuran 34 bita.
2. Tambahkan keduanya ke [Terapkan](https://rom-weaver.com/apply-rom-patches).
3. Baca baris **Info berkas**. Baris itu menampilkan tanda centang: patch mengharapkan CRC32 `3e30b9b3`, dan ROM memilikinya.
4. Pilih **Terapkan & unduh**.

Pesan gim berubah dari `HELLO WORLD` menjadi `ROM WORLD`. ROM hasil patch tetap berukuran 24.592 bita. Untuk memverifikasinya di [Checksum berkas](https://rom-weaver.com/file-checksum), tempel `888a122bc19f2146fb459420f99166b3649a7029` ke **Compare with an expected checksum**.

## Uji ROM hasil patch

Setelah **Terapkan** selesai, pilih **Mainkan** untuk memainkan hasilnya di browser. [Uji hasil Terapkan](test-roms-in-browser.md#uji-hasil-terapkan) menjelaskan apa yang dibuktikan dan tidak dibuktikan oleh pengujian itu.

## Terkait

- [Terapkan beberapa patch secara berurutan](apply-rom-patches.md#terapkan-beberapa-patch-secara-berurutan): hack yang menyertakan beberapa patch.
- [Ubah BPS ke IPS](../../how-to/convert-patch-format-browser.md) (bahasa Inggris): bila alat lain membutuhkan format berbeda.
- [Buat patch ROM](../../how-to/create-rom-patches.md) (bahasa Inggris): terbitkan BPS Anda sendiri.
- [Perbandingan BPS dan format lain](../../explanation/patch-formats.md#bps) (bahasa Inggris): alasan BPS menyimpan checksum.
- [Terapkan patch dengan CLI](../../how-to/cli-apply.md) (bahasa Inggris): pekerjaan yang sama lewat terminal.
- Format lain: [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (bahasa Inggris), dan [xdelta](apply-xdelta-patch-browser.md). Untuk lainnya, lihat [cara patch ROM](apply-rom-patches.md).
