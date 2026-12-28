# Ubah Z3DS atau ZCCI ke CCI online

Untuk dump kartrid, ganti `.3ds` ke `.cci` atau sebaliknya. [Ubah `.cia` yang sudah didekripsi ke `.cci`](../../how-to/convert-cia-to-cci-browser.md) (bahasa Inggris). Ekstrak `.z3ds` atau `.zcci` tanpa unggahan.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia, jadi nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Ekstrak berkas 3DS](#ekstrak-berkas-3ds)
- [Coba dengan kartrid latihan](#coba-dengan-kartrid-latihan)
- [Periksa nama berkas](#periksa-nama-berkas)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Jika emulator menolak berkas](#jika-emulator-menolak-berkas)
- [Periksa hasil dan ruang penyimpanan](#periksa-hasil-dan-ruang-penyimpanan)

<!-- END doctoc -->

## Ekstrak berkas 3DS

1. Buka [Extract](https://rom-weaver.com/extract-files).
2. Tambahkan satu berkas `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, atau `.z3dsx` ke bagian **Archive**. Anda juga dapat memilihnya dengan **Choose a Z3DS file** di halaman ini, atau meletakkannya di sini untuk membukanya di Extract.
3. Tunggu hingga berkas hasil ekstraksi muncul di bagian **Files**.
4. Pastikan berkas itu tetap terpilih, lalu pilih **Download 1 file**.
5. Simpan hasil unduhan sebelum menambahkan berkas lain.

Biarkan tab tetap terbuka sampai unduhan selesai. Jika berkas masih dalam ZIP atau 7z, Anda dapat menambahkan arsip tersebut.

## Coba dengan kartrid latihan

Simpan [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci), lalu tambahkan ke Extract. Berkas berukuran 484 bita ini adalah citra kartrid buatan, bukan gim. Emulator tidak dapat menjalankannya.

Extract menghasilkan `practice-cartridge.cci` berukuran 1.048.576 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Periksa nama berkas

| Berkas terkompresi | Hasil |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Berkas `.z3ds` dapat menghasilkan `.cci` jika isinya citra kartrid. Mengganti ekstensi `.zcia` menjadi `.z3ds` tidak mengubah CIA menjadi citra kartrid. Untuk itu, ikuti [panduan mengubah CIA ke CCI](../../how-to/convert-cia-to-cci-browser.md) (bahasa Inggris).

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **is not an archive or disc image that Extract can open** | Isi berkas bukan Z3DS, apa pun nama berkasnya. Dapatkan kembali berkas terkompresi yang asli. |
| Ekstraksi berhenti karena galat | Berkas tidak lengkap atau rusak. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin atau unduh ulang. |

## Jika emulator menolak berkas

Ekstraksi hanya menghapus kompresi dan tidak mendekripsi ROM. Periksa apakah emulator Anda memerlukan salinan yang sudah didekripsi.

## Periksa hasil dan ruang penyimpanan

Jika Anda masih menyimpan berkas asli tanpa kompresi, bandingkan keduanya di [Checksum](https://rom-weaver.com/file-checksum). Simpan salinan terkompresi sampai hasilnya selesai diuji.

Sediakan ruang untuk berkas hasil ekstraksi dan unduhannya. Untuk menerapkan patch, Anda tidak perlu mengekstrak dulu: [terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris) apa adanya. Untuk mengompresnya kembali, ikuti [panduan mengubah 3DS ke Z3DS](../../how-to/convert-to-z3ds-browser.md) (bahasa Inggris).
