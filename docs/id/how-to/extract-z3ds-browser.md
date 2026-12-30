# Z3DS/ZCCI ke CCI: dekompres ROM 3DS

Dekompres berkas Z3DS (`.z3ds`, `.zcci`) ke berkas 3DS biasa di browser, atau [ubah `.cia` yang sudah didekripsi ke `.cci`](convert-cia-to-cci-browser.md). Berkas tetap di perangkat.

Mendukung `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, dan `.z3dsx`. Tips: untuk gim kartrid, `.3ds` dan `.cci` adalah format yang sama, sehingga Anda dapat mengganti nama yang satu ke yang lain.

<!-- START doctoc -->
## Table of contents

- [Dekompres berkas Nintendo 3DS](#dekompres-berkas-nintendo-3ds)
- [Coba dengan kartrid latihan](#coba-dengan-kartrid-latihan)
- [Periksa nama berkas hasil ekstraksi](#periksa-nama-berkas-hasil-ekstraksi)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasil dan penyimpanan](#periksa-hasil-dan-penyimpanan)

<!-- END doctoc -->

## Dekompres berkas Nintendo 3DS

1. Buka [Ekstrak](https://rom-weaver.com/extract-files).
2. Tambahkan satu berkas `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, atau `.z3dsx` ke bagian **Arsip**. Anda juga dapat memakai **Pilih berkas Z3DS** di halaman ini, atau meletakkannya di sini untuk membukanya di **Ekstrak**.
3. Tunggu hingga berkas tanpa kompresi muncul di bagian **Files**.
4. Pastikan berkas itu tetap dicentang, lalu pilih **Unduh 1 berkas**.
5. Simpan hasil unduhan sebelum menambahkan berkas terkompresi lain.

Biarkan halaman tetap terbuka sampai ekstraksi dan unduhan selesai. Untuk menghentikan ekstraksi, pilih tombol batal (**×**) pada bilah kemajuan.

Jika berkas terkompresi Anda ada di dalam arsip `.zip` atau `.7z`, Anda dapat menambahkan arsip itu saja. **Ekstrak** juga membuka berkas terkompresi yang didukung di dalamnya.

## Coba dengan kartrid latihan

Simpan [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci), lalu tambahkan ke **Ekstrak**. Berkas berukuran 484 bita ini adalah berkas uji citra kartrid kecil, bukan gim asli, sehingga emulator tidak dapat menjalankannya.

**Ekstrak** menghasilkan `practice-cartridge.cci` berukuran 1.048.576 bita. Checksum SHA-1 (sidik jari digital) berkas itu di [Checksum berkas](https://rom-weaver.com/file-checksum) adalah `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Periksa nama berkas hasil ekstraksi

Gunakan nama berkas yang tampil di **Files**. `.zcia` menghasilkan `.cia`, `.zcci` menghasilkan `.cci`, `.zcxi` menghasilkan `.cxi`, dan `.z3dsx` menghasilkan `.3dsx`.

Berkas `.z3ds` menghasilkan `.cci` jika isinya berupa citra kartrid, bukan selalu berakhiran `.3ds`. `.zcci` adalah citra kartrid `.cci` yang dikompresi, jadi mengekstraknya menghasilkan kembali `.cci`.

Periksa [referensi nama berkas Z3DS](../../reference/formats.md#z3ds-filename-variants) (bahasa Inggris) untuk daftar lengkapnya. Mengganti ekstensi `.zcia` menjadi `.z3ds` tidak mengubah paket CIA menjadi citra kartrid; untuk itu, [ubah CIA ke CCI](convert-cia-to-cci-browser.md).

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **bukan arsip atau citra cakram yang dapat dibuka Ekstrak** | Isi berkas bukan data Z3DS, apa pun namanya. Dapatkan kembali berkas terkompresi yang asli. |
| Ekstraksi berhenti karena galat | Berkas tidak lengkap atau rusak. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin atau unduh ulang. |
| Emulator menolak berkas hasil ekstraksi | Dekompresi hanya membuka kompresi Z3DS. Jika gim didump dalam keadaan terenkripsi dari 3DS tanpa didekripsi terlebih dahulu, sebagian besar emulator tetap tidak akan menjalankannya. |

## Periksa hasil dan penyimpanan

Buka berkas hasil ekstraksi di emulator atau alat yang kompatibel. Dekompresi hanya menghapus kompresi Z3DS; ini tidak mendekripsi ROM yang terenkripsi atau mengubah format gimnya.

Jika Anda memiliki checksum berkas asli tanpa kompresi, periksa unduhan Anda di [Checksum berkas](https://rom-weaver.com/file-checksum) dan tempel nilai yang diharapkan ke **Compare with an expected checksum**.

Pastikan browser dan folder unduhan Anda memiliki ruang kosong yang cukup untuk berkas tanpa kompresi. Simpan salinan terkompresi sampai Anda memeriksa hasil unduhannya.

Anda tidak perlu mendekompres berkas sebelum mematchnya. [Terapkan patch pada ROM 3DS](../../how-to/patch-3ds-roms-browser.md) (bahasa Inggris) apa adanya.

Untuk membalikkan alur kerja ini, [kompres ROM Nintendo 3DS ke Z3DS](convert-to-z3ds-browser.md). Untuk kontainer lain, gunakan [Ekstrak berkas](../../how-to/extract-files-browser.md) (bahasa Inggris).
