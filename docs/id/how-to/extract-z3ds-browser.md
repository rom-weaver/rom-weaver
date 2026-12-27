# Ubah Z3DS atau ZCCI ke CCI online

Ekstrak ROM Nintendo 3DS berformat `.z3ds` atau `.zcci` di browser tanpa mengunggah berkas. Dump kartrid `.3ds` sudah berupa `.cci`, jadi cukup ganti ekstensinya.

<!-- START doctoc -->
## Table of contents

- [Ekstrak berkas 3DS](#ekstrak-berkas-3ds)
- [Periksa nama berkas](#periksa-nama-berkas)
- [Jika emulator menolak berkas](#jika-emulator-menolak-berkas)
- [Periksa hasil dan ruang penyimpanan](#periksa-hasil-dan-ruang-penyimpanan)

<!-- END doctoc -->

## Ekstrak berkas 3DS

1. Buka [Extract](https://rom-weaver.com/extract-files).
2. Tambahkan satu berkas `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, atau `.z3dsx` ke bagian **Archive**.
3. Tunggu hingga berkas hasil ekstraksi muncul di bagian **Files**.
4. Pastikan berkas itu tetap terpilih, lalu pilih **Download 1 file**.
5. Simpan hasil unduhan sebelum menambahkan berkas lain.

Biarkan tab tetap terbuka sampai unduhan selesai. Jika berkas masih dalam ZIP atau 7z, Anda dapat menambahkan arsip tersebut.

## Periksa nama berkas

| Berkas terkompresi | Hasil |
| --- | --- |
| `.zcci` | `.cci` |
| `.zcxi` | `.cxi` |
| `.zcia` | `.cia` |
| `.z3dsx` | `.3dsx` |

Berkas `.z3ds` dapat menghasilkan `.cci` jika isinya citra kartrid. Mengganti ekstensi `.zcia` menjadi `.z3ds` tidak mengubah CIA menjadi citra kartrid. Untuk itu, ikuti [panduan mengubah CIA ke CCI](../../how-to/convert-cia-to-cci-browser.md) (bahasa Inggris).

## Jika emulator menolak berkas

Ekstraksi hanya menghapus kompresi dan tidak mendekripsi ROM. Periksa apakah emulator Anda memerlukan salinan yang sudah didekripsi.

Jika ekstraksi berhenti karena galat, berkas mungkin tidak lengkap atau rusak. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin ulang.

## Periksa hasil dan ruang penyimpanan

Jika Anda masih menyimpan berkas asli tanpa kompresi, bandingkan keduanya di [Checksum](https://rom-weaver.com/file-checksum). Simpan salinan terkompresi sampai hasilnya selesai diuji.

Sediakan ruang untuk berkas hasil ekstraksi dan unduhannya. Untuk mengompresnya kembali, ikuti [panduan mengubah 3DS ke Z3DS](../../how-to/convert-to-z3ds-browser.md) (bahasa Inggris).
