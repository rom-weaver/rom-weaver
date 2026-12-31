# Cara bermain dan menguji ROM di browser

Mainkan ROM lokal dan gim yang sudah dipatch di browser dengan emulator rom-weaver, tanpa unggahan atau akun. Save tetap di browser Anda.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Platform yang didukung](#platform-yang-didukung)
- [Muat ROM](#muat-rom)
- [Uji hasil Apply](#uji-hasil-apply)
- [Save dan penyimpanan](#save-dan-penyimpanan)
- [Ekspor dan pulihkan save](#ekspor-dan-pulihkan-save)
- [Layar penuh dan fitur lain](#layar-penuh-dan-fitur-lain)
- [MSU-1, server, dan penyimpanan](#msu-1-server-dan-penyimpanan)

<!-- END doctoc -->

## Platform yang didukung

Emulator browser memakai EmulatorJS dan memainkan gim untuk sistem berikut:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube, dan Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X, dan Saturn.
- Atari: 2600, 7800, dan Lynx.
- NEC: PC Engine, TurboGrafx-16, dan SuperGrafx.
- SNK: Neo Geo Pocket dan Neo Geo Pocket Color.
- Bandai: WonderSwan dan WonderSwan Color.
- Sony: PlayStation, PlayStation 2, dan PSP.

Untuk Dreamcast atau Sega CD, Anda memerlukan emulator untuk platform itu. Mengonversi, mematch, atau mengidentifikasi ROM di rom-weaver tidak berarti pemutar browser mendukungnya. [Dukungan emulator browser](../../reference/formats.md#browser-emulator-support) (bahasa Inggris) mencantumkan batas platform dan inti yang tepat.

## Muat ROM

1. Buka [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Letakkan ROM di **Load a game**, atau pilih area itu untuk memilih berkas.
3. Bila pemutar menampilkan **START GAME**, pilih itu. Perangkat layar sentuh dapat memerlukan ketukan itu sebelum pemutaran dimulai.
4. Gunakan bilah kontrol di bawah gim, atau di atasnya pada perangkat layar sentuh. **Menu** menjeda gim dan membukanya di samping. Pilih **Resume**, atau **Menu** lagi, untuk kembali.

Menu memiliki bagian **Play**, **Save states**, **In-game save**, **Picture**, **Capture**, **Controls**, **Cheats**, dan **Core options**. Pemutar sempit memilih bagian dari daftar. Pencarian menemukan pengaturan di semua bagian itu.

Gim berhenti dengan suaranya saat Anda beralih ke aplikasi atau tab lain atau mengunci layar, lalu berlanjut saat Anda kembali. Di iPhone dan iPad, suaranya tetap ada dalam mode senyap.

Anda juga dapat menambahkan arsip ZIP atau 7z. Jika arsip berisi beberapa ROM, pilih satu untuk dimainkan. Lembar deskripsi cakram dan trek terkait dihitung sebagai satu pilihan. CHD PlayStation, Mega Drive, atau Genesis terbuka tanpa ekstraksi, begitu juga CHD PlayStation 2. CHD yang dikenali sebagai Sega CD atau Mega-CD tidak memiliki inti bawaan dan tidak diputar.

Jika memerlukan berkas latihan, buka [ROM Emulator terpandu](https://rom-weaver.com/rom-emulator?guide=play). Fitur itu memuat ROM NES homebrew kecil dari proyek ini.

## Uji hasil Apply

Untuk menguji ROM hasil patch secara online, kirim hasil Apply langsung ke pemutar browser:

1. Muat ROM dan patch Anda di [halaman Apply](https://rom-weaver.com/apply-rom-patches).
2. Di **Options**, pertahankan **Open the Emulator after patching** pada **With a button** (atau pilih **Automatically**), lalu terapkan patch.
3. Pilih **Play it** setelah Apply selesai. Jika tombolnya dinonaktifkan karena platform tidak dapat diuji, gunakan emulator lain atau perangkat keras tujuan.
4. Mainkan cukup jauh untuk mencakup isi yang dipatch.
5. Kembali ke Apply dan unduh hasilnya jika belum mengunduhnya.

**Open the Emulator after patching** dapat membuka emulator secara otomatis atau menyembunyikan tombolnya. Apply melewati pengujian otomatis untuk platform yang tidak didukung. Tombol yang dinonaktifkan menyebut platform yang tidak didukung.

Uji emulator tidak membuktikan bahwa setiap bagian patch berfungsi. Simpan original yang bersih dan uji jalur penting di perangkat keras tujuan bila memungkinkan. Untuk memastikan dump yang tepat, gunakan [Checksum](../../how-to/checksum-roms-browser.md) atau [Identify](../../how-to/identify-roms-browser.md) (keduanya bahasa Inggris); gim yang menyala tidak membuktikan checksum-nya.

## Save dan penyimpanan

**Save** di bilah pemutar menyimpan save state ke slot kosong berikutnya. Saat kesembilan slot terisi, **Save** menggantikan slot yang bergaris tepi. Pilih **Load** untuk melihat slot sebagai gambar, lalu pilih gambar untuk kembali ke sana. **Undo** membatalkan penyimpanan, pemuatan, atau penghapusan. Pesan dengan **Undo** tetap tampil sampai Anda menutupnya, melakukan hal lain yang dapat dibatalkan, atau menimpa slot yang dipulihkannya. **Undo** setelah memuat atau memulai ulang membuang kemajuan sejak saat itu.

rom-weaver 0.30.0 mengganti emulator dan inti untuk semua sistem. Permainan mungkin tidak berlanjut dengan benar saat Anda memuat save state dari versi sebelumnya. Hal ini tidak memengaruhi penyimpanan yang dilakukan di dalam game.

Di **Save states**, pilih nama slot untuk mengganti, mengunduh, atau menghapusnya. **Save here next** menentukan tempat **Save** berikutnya menulis. **Where you stopped** menyimpan posisi yang disimpan oleh **Stop** terakhir. **Load a state file** memuat state yang diunduh. Tombol pintas emulator memakai slot yang sama.

Save dalam gim (SRAM) disimpan saat Anda bermain. **In-game save** mencantumkan save terbaru dan menandai yang sedang dipakai. Pilih yang lebih lama untuk memulai ulang gim dari sana. **Saves to keep** menentukan jumlah yang disimpan daftar: 3, 5, 10, atau 20. Anda juga dapat mengekspor atau mengimpor berkas save di sana. PlayStation 2, PSP, GameCube, Wii, dan Nintendo 3DS tidak memiliki daftar: mereka menyimpan ke kartu bersama atau ke folder.

Save state dan SRAM tetap di browser ini. Setiap save memakai SHA-1 ROM sebagai identitasnya; karena itu ROM yang sama menemukan save-nya meski berkasnya diganti nama. Cakram PlayStation, Saturn, atau GameCube juga menemukan save-nya setelah dikompres atau diekstrak, misalnya dari BIN ke CHD atau dari ISO ke RVZ. [ID save browser](../../reference/formats.md#browser-save-ids) (bahasa Inggris) mencantumkan format yang berbagi save.

## Ekspor dan pulihkan save

Ekspor save sebelum menghapus data browser atau berpindah ke browser lain. Save dalam gim Nintendo 3DS disimpan dalam folder dan tidak muncul di **Emulator saves**.

1. Muat ROM di [halaman ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Buat save state dari bilah pemutar, atau simpan di dalam gim.
3. Buka **Settings** dan pilih **Saves & storage**. Di ponsel, buka **Menu** → **Storage**.
4. Temukan ROM di **Emulator saves**.
5. Pilih **Export** dan simpan berkas ZIP yang diunduh.

Untuk memulihkan save di browser yang memiliki ROM sama, buka **Settings** → **Saves & storage**, pilih **Import save**, pilih ZIP hasil ekspor rom-weaver, lalu pilih **Import**. Pastikan nama ROM dan SHA-1 muncul di **Emulator saves**, lalu muat ROM yang sama di Emulator. Save dalam gim dimuat otomatis; untuk save state, pilih **Load** di bilah pemutar, lalu gambar slotnya.

Cadangan hanya mengganti save dalam gim jika cadangan itu berisi save tersebut. Slot yang tidak ada dalam cadangan tetap tersimpan di perangkat ini. Aturan ini juga berlaku untuk salinan yang mengalami konflik. Selain itu, saat Anda mengimpor salinan yang mengalami konflik, setiap slot yang terisi menyimpan status terbaru. Jika salah satu waktu penyimpanan tidak tersedia, status di perangkat tetap digunakan.

**Saves & storage** juga menerima ekspor JSON tanpa kompresi yang lebih lama. Dengan **Export all saves**, Anda mencadangkan setiap save. Simpan ZIP itu terpisah dari data browser. Isinya satu cadangan JSON per gim. Gim yang save-nya tidak dapat diekspor tidak disertakan, dan panel menyebut namanya. Impor ZIP itu untuk memulihkan semua save di dalamnya; halaman itu menyebut berapa yang diimpor. Anda juga dapat meletakkan ZIP atau JSON hasil ekspor di halaman mana pun: **Saves & storage** terbuka dengan berkas siap diimpor.

## Layar penuh dan fitur lain

Pilih **Full** di bilah pemutar untuk masuk layar penuh, dan **Exit** untuk keluar. Dengan mouse, bilahnya melayang di atas gambar dan tersembunyi setelah 3 detik tanpa gerakan. Di iPhone dan iPad, tombol itu memakai pemutar selayar jendela; Safari tidak menawarkan layar penuh untuk jenis konten ini. Pemutar sempit menampilkan lebih sedikit tombol; aksi lain ada di **Menu**.

Pilih **Choose another ROM** untuk mengganti gim saat ini. Pilih **Stop** di bilah pemutar untuk menghentikan gim. rom-weaver menyimpan posisi dan save dalam gim, serta mempertahankan ROM: pilih **Resume** untuk kembali ke posisi yang sama atau **Start from the beginning** untuk memulai ulang. Setelah memuat ulang atau menutup halaman, tambahkan ROM yang sama untuk mendapatkan **Resume** lagi.

Gim terjeda yang lebih besar dari 128 MiB, seperti citra cakram, ditutup saat aksi lain dimulai, misalnya Apply atau Compress. Gim itu juga ditutup jika Anda menambahkan lebih dari 1 GiB berkas sekaligus di halaman lain. Peringatan di halaman lain muncul saat gim seperti itu terjeda. Save dalam gim dipertahankan, tetapi kemajuan sejak penyimpanan terakhir hilang; muat gim lagi untuk melanjutkan.

## MSU-1, server, dan penyimpanan

Emulator juga mendukung paket audio MSU-1 untuk gim Super Nintendo, ROM dari folder lokal dan server Anda sendiri, serta penyimpanan ke server WebDAV. Fitur itu, pengaturan lain, dan cara mengatasi gim yang tidak mau menyala dijelaskan di [panduan lengkap](../../how-to/test-roms-in-browser.md) (bahasa Inggris).

Jika ruang atau memori penuh, tutup tab lain yang berat, kosongkan ruang disk, atau nonaktifkan **Store emulator saves on this device** di **Settings**. Save state dan SRAM baru tidak akan disimpan; yang sudah ada tetap di **Saves & storage** sampai Anda menghapusnya.
