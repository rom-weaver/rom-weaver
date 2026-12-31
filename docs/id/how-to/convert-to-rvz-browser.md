# Ubah ISO ke RVZ online

Kompres citra cakram GameCube atau Wii menjadi RVZ langsung di browser. Gim Anda tetap di perangkat, tanpa unggahan atau akun.

<!-- START doctoc -->
## Table of contents

- [Tambahkan ISO](#tambahkan-iso)
- [Buat RVZ](#buat-rvz)
- [Coba dengan cakram latihan](#coba-dengan-cakram-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)

<!-- END doctoc -->

## Tambahkan ISO

Untuk mulai langsung di sini, pilih **Pilih berkas ISO** di halaman ini, atau jatuhkan berkas Anda ke halaman.

1. Atau buka [Kompres](https://rom-weaver.com/compress-files) dan tambahkan satu berkas `.iso`, `.gcm`, atau `.wbfs` GameCube atau Wii ke bagian **Masukan**.
2. Hapus berkas tambahan sehingga hanya satu cakram itu yang ada di **Masukan**.

Gunakan citra cakram GameCube atau Wii yang asli. Mengganti nama berkas konsol lain menjadi `.iso` tidak membuatnya bisa menjadi RVZ.

**Kompres** menerima satu berkas `.wbfs` utuh yang tidak terpecah. Jika gim Anda terbagi menjadi `.wbfs`, `.wbf1`, dan bagian berikutnya untuk diska FAT32, [ekstrak dulu menjadi ISO](../../how-to/convert-wbfs-to-iso-browser.md#extract-the-iso) (bahasa Inggris).

Jika cakram ada di dalam berkas `.zip`, `.7z`, atau `.wbfs`, tambahkan berkas itu ke **Kompres**, pilih entri cakramnya, lalu pilih **Tambahkan 1 berkas**.

## Buat RVZ

1. Di bagian **Keluaran**, pilih `.rvz` dari menu tarik-turun format.
2. Pertahankan nama berkas keluaran atau ketik nama baru tanpa ekstensi.
3. Pertahankan pengaturan bawaan **Opsi** (disarankan untuk sebagian besar pengguna), atau buka **Opsi** untuk menyesuaikan tingkat kompresi atau ukuran blok.
4. Pilih **Kompres & unduh** dan tunggu hingga browser selesai.
5. Berkas `.rvz` Anda terunduh saat sudah siap. Jika tidak tersimpan, pilih **Download again** (atau tombol unduh nama berkasnya).

Jika `.rvz` tidak ada di **Keluaran**, pastikan **Masukan** hanya berisi satu cakram GameCube atau Wii. Beberapa berkas sekaligus menawarkan format arsip (`.zip` atau `.7z`). Berkas `.iso` dari konsol lain, seperti DVD PS2 atau cakram PC, tidak akan menawarkan `.rvz`.

Biarkan tab ini tetap terbuka sampai kompresi dan unduhan selesai. Untuk berhenti lebih awal, pilih tombol batal pada bilah kemajuan.

## Coba dengan cakram latihan

[Ekstrak](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) untuk mendapatkan `practice-disc.iso` (`1.048.576` bita). Ini adalah berkas uji kecil, bukan gim yang dapat dimainkan, sehingga tidak akan menyala di emulator.

Tambahkan `practice-disc.iso` ke **Kompres** dan pilih `.rvz`. Ekstrak `.rvz` baru Anda kembali ke ISO dan periksa checksum SHA-1-nya (sidik jari digital). Nilainya adalah `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` di kedua kalinya karena RVZ bersifat lossless.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| `.rvz` tidak ada di **Keluaran** | Sisakan satu berkas `.iso`, `.gcm`, atau `.wbfs` tunggal di **Masukan**. Isinya harus berupa cakram GameCube atau Wii, apa pun nama berkasnya. |
| Cakram berasal dari konsol lain | Gunakan [CHD](convert-to-chd-browser.md) untuk citra CD atau DVD. |
| Halaman kehabisan memori atau ruang penyimpanan | Tutup tab lain yang berat dan kosongkan ruang disk, atau gunakan [kompresi lewat aplikasi lokal](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (bahasa Inggris). |

## Periksa hasilnya

Buka berkas `.rvz` di Dolphin atau emulator lain yang mendukung RVZ. Simpan ISO asli Anda sampai Anda menguji berkas baru.

Untuk memastikan tidak ada data gim yang berubah, [dekompres RVZ kembali ke ISO](convert-rvz-to-iso-browser.md). Bandingkan checksum ISO itu dengan ISO asli Anda di [Checksum berkas](https://rom-weaver.com/file-checksum).

Sediakan ruang kosong yang cukup di perangkat Anda untuk ISO dan keluaran terkompresi. Ukuran akhir berkas bergantung pada gim dan pengaturannya. (Jika Anda menyesuaikan **Ukuran blok** di **Opsi**, bawaannya adalah `131072` bita dan menerima bilangan pangkat dua dari `32768` hingga `1073741824` bita, seperti `65536` atau `1048576`.)

Untuk menerapkan mod atau terjemahan lebih dulu, [terapkan patch pada cakram GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) (bahasa Inggris) dan simpan sebagai `.rvz`.

[Memilih format kompresi](../../explanation/compression-formats.md) (bahasa Inggris) membandingkan RVZ dengan CHD dan Z3DS. Untuk cakram lain, gunakan [pengonversi CHD](convert-to-chd-browser.md), termasuk untuk [BIN/CUE ke CHD](convert-to-chd-browser.md#ubah-cakram-bincue-ke-chd).
