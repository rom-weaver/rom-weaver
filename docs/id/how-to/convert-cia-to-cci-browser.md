# Cara mengubah CIA ke CCI online

Ubah paket Nintendo 3DS `.cia` yang sudah didekripsi menjadi citra kartrid `.cci` di browser. Tidak ada unggahan, dan partisi gim disalin tanpa perubahan.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Ubah berkas CIA](#ubah-berkas-cia)
- [Coba dengan paket latihan](#coba-dengan-paket-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Ubah berkas CIA

1. Buka [Convert](https://rom-weaver.com/convert-files).
2. Tambahkan satu berkas `.cia`. Anda juga dapat meletakkannya di sini atau memakai **Choose a CIA file** di halaman ini.
3. Di bagian **Output**, pertahankan **CCI**. Ubah nama berkas jika diinginkan.
4. Pilih **Convert**.
5. Berkas `.cci` terunduh saat sudah siap. Jika tidak tersimpan, pilih tombol **Download**.

Untuk menyimpan `.cia` itu sendiri dalam berkas yang lebih kecil, pilih **.zcia**. Itu tidak membuat citra kartrid.

Biarkan halaman tetap terbuka sampai konversi dan unduhan selesai. Untuk menghentikan konversi, gunakan bilah kemajuan.

Mengganti nama `.cia` menjadi `.cci` tidak mengubah isinya. `.cci` dan `.3ds` milik kartrid adalah format yang sama. Anda dapat mengganti nama hasilnya menjadi `.3ds`.

Jika berkas Anda adalah `.zcia`, [ekstrak dulu](extract-z3ds-browser.md). Jika berkas ada di dalam ZIP atau 7z, ekstrak arsip itu dulu. Setelah itu tambahkan berkas `.cia`-nya sendiri.

## Coba dengan paket latihan

Simpan [practice-package.cia](../../samples/practice-discs/practice-package.cia), lalu tambahkan ke Convert. Berkas berukuran 17.216 bita ini adalah berkas buatan, bukan gim. Emulator tidak dapat menjalankannya.

Convert menghasilkan `practice-package.cci` berukuran 18.944 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| Berkas **is encrypted** | rom-weaver tidak memiliki kunci konsol. Dekripsi CIA dengan alat yang memakai kunci dari konsol Anda sendiri. Lalu konversi salinan yang sudah didekripsi. |
| Berkas **is an update, downloadable content, or a system title** | Berkas jenis ini tidak memiliki bentuk kartrid. Pasang CIA di emulator atau konsol Anda. |
| Berkas **is cut short** | Berkas tidak lengkap. Bandingkan ukurannya dengan sumbernya, lalu salin atau unduh ulang. |

## Periksa hasilnya

Buka `.cci` di emulator Anda. Simpan `.cia` sampai hasilnya selesai diperiksa.

Jika Convert memperingatkan bahwa isi **does not match its SHA-256**, CIA mungkin rusak. Beberapa alat dekripsi mempertahankan hash lama, jadi berkas yang baik pun dapat menampilkan peringatan ini.

Header kartrid yang baru tidak ditandatangani. Dua paket homebrew yang dikonversi berjalan di Azahar 2127.1.1. Konversi ini belum diuji di konsol atau flashcart. Gim asli dengan data save juga belum diuji.

Untuk memperkecil hasilnya, [kompres ke ZCCI](convert-to-z3ds-browser.md). Untuk mengonversi lewat terminal, gunakan [panduan arsip CLI](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (bahasa Inggris). [Referensi format](../../reference/formats.md#cia-to-cci) (bahasa Inggris) mencantumkan isi header yang baru.
