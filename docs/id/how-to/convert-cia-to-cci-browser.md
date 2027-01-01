# Cara mengubah CIA ke CCI online

Ubah berkas Nintendo 3DS `.cia` yang sudah didekripsi menjadi citra kartrid `.cci` untuk dijalankan langsung di emulator. Berkas tetap di perangkat.

Berkas `.cia` adalah paket 3DS yang dapat dipasang. ROM Weaver hanya mengonversi `.cia` ke `.cci`, bukan sebaliknya (`.cci` ke `.cia`).

<!-- START doctoc -->
## Table of contents

- [Ubah berkas CIA](#ubah-berkas-cia)
- [Coba dengan paket latihan](#coba-dengan-paket-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Ubah berkas CIA

1. Buka [Konversi](https://rom-weaver.com/convert-files).
2. Tambahkan satu berkas `.cia` ke **Masukan** (di bawah **ROM dan berkas**). Anda juga dapat meletakkannya di sini atau memakai **Pilih berkas CIA** di halaman ini.
3. Di bagian **Keluaran**, pertahankan **CCI**. Ubah nama berkas jika diinginkan (tanpa ekstensi berkas).
4. Pilih **Konversi & unduh** (atau **Konversi** di sebagian browser ponsel).
5. Berkas `.cci` terunduh saat sudah siap. Jika tidak tersimpan otomatis, pilih tombol **Download again** (atau **Unduh**) yang tampil bersama nama berkasnya.

Data gim di dalam paket disalin tanpa diubah. Untuk memperkecil `.cia` itu sendiri tanpa mengubahnya menjadi citra kartrid, pilih **.zcia** di **Keluaran**.

Biarkan halaman tetap terbuka sampai konversi dan unduhan selesai. Untuk menghentikan konversi, pilih tombol batal (**×**) pada bilah kemajuan.

Mengganti nama `.cia` menjadi `.cci` tidak mengonversinya. `.cci` dan `.3ds` milik kartrid adalah format yang sama, jadi Anda dapat mengganti nama hasil `.cci` menjadi `.3ds` jika emulator Anda mengharapkan `.3ds`.

Jika berkas Anda adalah `.zcia`, [dekompres dulu](extract-z3ds-browser.md). Jika berkas ada di dalam `.zip` atau `.7z`, ekstrak arsip itu dulu, lalu tambahkan berkas `.cia`-nya sendiri.

## Coba dengan paket latihan

Simpan [practice-package.cia](../../samples/practice-discs/practice-package.cia), lalu tambahkan ke **Konversi**. Berkas berukuran 17.216 bita ini adalah berkas uji kecil, bukan gim asli, sehingga emulator tidak dapat menjalankannya.

**Konversi** menghasilkan `practice-package.cci` berukuran 18.944 bita. Checksum SHA-1 (sidik jari digital) berkas itu di [Checksum berkas](https://rom-weaver.com/file-checksum) adalah `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| Berkas **terenkripsi** (`is encrypted`) | ROM Weaver tidak memiliki kunci konsol. Dekripsi `.cia` terlebih dahulu dengan alat yang memakai kunci dari konsol 3DS Anda sendiri, lalu konversi salinan yang sudah didekripsi. |
| Berkas **adalah pembaruan, konten unduhan, atau judul sistem** | Hanya gim, demo, dan homebrew yang dapat menjadi citra kartrid. Pasang pembaruan, DLC, atau judul sistem di emulator atau konsol Anda. |
| Berkas terpotong (`cut short`) | Berkas tidak lengkap. Bandingkan ukurannya dengan sumbernya, lalu salin atau unduh ulang. |

## Periksa hasilnya

Buka `.cci` di emulator Anda. Simpan `.cia` asli sampai hasilnya selesai diperiksa.

Jika **Konversi** memperingatkan bahwa isi **does not match its SHA-256**, `.cia` mungkin rusak. Beberapa alat dekripsi menyisakan hash lama, sehingga berkas yang berfungsi pun dapat menampilkan peringatan ini.

Header kartrid yang baru tidak memiliki tanda tangan Nintendo (unsigned), sehingga emulator dapat menjalankannya sementara konsol asli atau flashcart mungkin menolaknya. Dua paket homebrew yang dikonversi berjalan di Azahar 2127.1.1. Konsol asli, flashcart, dan gim komersial dengan data save belum diuji.

Untuk memperkecil hasilnya, [kompres ke ZCCI](convert-to-z3ds-browser.md). Untuk mengonversi lewat terminal, gunakan [panduan arsip CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (bahasa Inggris). [Referensi format](../../reference/formats.md#cia-to-cci) (bahasa Inggris) mencantumkan isi header yang baru.
