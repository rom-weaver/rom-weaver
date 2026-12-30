# Cara mengubah RVZ ke ISO secara online

Ubah RVZ GameCube atau Wii menjadi ISO langsung di browser tanpa memasang Dolphin. Berkas tetap di perangkat Anda selama proses ekstraksi.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Ekstrak dan unduh ISO](#ekstrak-dan-unduh-iso)
- [Coba dengan cakram latihan](#coba-dengan-cakram-latihan)
- [Jika konversi gagal](#jika-konversi-gagal)
- [Periksa hasilnya](#periksa-hasilnya)
- [Jika ruang penyimpanan tidak cukup](#jika-ruang-penyimpanan-tidak-cukup)

<!-- END doctoc -->

## Ekstrak dan unduh ISO

1. Buka [Extract](https://rom-weaver.com/extract-files).
2. Tambahkan satu berkas `.rvz` ke bagian **Archive**. Anda juga dapat memilihnya dengan **Choose a CHD or RVZ file** di halaman ini. Atau letakkan di sini untuk membukanya di Extract.
3. Tunggu hingga berkas ISO muncul di bagian **Files**. Misalnya, `gim.rvz` akan menghasilkan `gim.iso`.
4. Pastikan berkas ISO tetap terpilih, lalu pilih **Download 1 file**.
5. Simpan berkas `.iso` dan biarkan tab tetap terbuka sampai unduhan selesai.

Tambahkan berkas RVZ berikutnya setelah unduhan selesai.

## Coba dengan cakram latihan

Simpan [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz), lalu tambahkan ke Extract. Berkas berukuran 2.728 bita ini adalah citra GameCube buatan, bukan gim. Emulator tidak dapat menjalankannya.

Extract menghasilkan `practice-disc.iso` berukuran 1.048.576 bita. SHA-1 berkas itu di [Checksum](https://rom-weaver.com/file-checksum) adalah `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Jika konversi gagal

| Yang Anda lihat | Yang perlu dilakukan |
| --- | --- |
| **is not an archive or disc image that Extract can open** | Isi berkas bukan RVZ, apa pun nama berkasnya. Dapatkan kembali berkas `.rvz` yang asli. |
| Ekstraksi berhenti di tengah jalan karena galat | RVZ tidak lengkap atau rusak. Bandingkan ukuran atau checksum dengan sumbernya, lalu salin atau unduh ulang. |
| Memori atau ruang penyimpanan habis | Lihat [Jika ruang penyimpanan tidak cukup](#jika-ruang-penyimpanan-tidak-cukup). |

## Periksa hasilnya

Jika Anda masih menyimpan ISO asli, buka [Checksum](https://rom-weaver.com/file-checksum). Bandingkan nilai checksum ISO asli dan ISO hasil ekstraksi dengan algoritme yang sama.

Uji ISO di emulator sebelum menghapus RVZ. Untuk menerapkan patch, Anda tidak memerlukan ISO. [Terapkan patch pada cakram GameCube atau Wii](../../how-to/patch-gamecube-wii-games-browser.md) (bahasa Inggris) langsung dalam format RVZ. Untuk mengompresnya kembali, ikuti [panduan mengubah ISO ke RVZ](convert-to-rvz-browser.md).

## Jika ruang penyimpanan tidak cukup

Berkas ISO biasanya lebih besar daripada RVZ. Sediakan ruang untuk ISO hasil ekstraksi, berkas sementara browser, dan salinan yang diunduh.

Ukuran maksimum bergantung pada memori perangkat, kuota browser, dan ruang kosong. Tutup tab lain yang berat dan kosongkan ruang disk. Jika ekstraksi terus gagal, coba [ekstraksi RVZ lewat aplikasi lokal](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (bahasa Inggris).

Untuk format lain, lihat [panduan ekstraksi berkas](../../how-to/extract-files-browser.md) (bahasa Inggris).
