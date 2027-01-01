# Main dan uji ROM: emulator browser

Mainkan ROM lokal dan gim yang sudah dipatch di browser dengan emulator bawaan ROM Weaver, tanpa unggahan atau akun. Save tetap di perangkat Anda.

<!-- START doctoc -->
## Table of contents

- [Platform yang didukung](#platform-yang-didukung)
- [Muat ROM](#muat-rom)
- [Uji hasil Terapkan](#uji-hasil-terapkan)
- [Save dan penyimpanan](#save-dan-penyimpanan)
- [Ekspor dan pulihkan save](#ekspor-dan-pulihkan-save)
- [Layar penuh dan fitur lain](#layar-penuh-dan-fitur-lain)
- [Main bersama teman](#main-bersama-teman)
- [MSU-1, server, dan penyimpanan](#msu-1-server-dan-penyimpanan)

<!-- END doctoc -->

## Platform yang didukung

Emulator browser memainkan gim untuk sistem berikut:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube, dan Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X, dan Saturn.
- Atari: 2600, 7800, dan Lynx.
- NEC: PC Engine, TurboGrafx-16, dan SuperGrafx.
- SNK: Neo Geo Pocket dan Neo Geo Pocket Color.
- Bandai: WonderSwan dan WonderSwan Color.
- Sony: PlayStation, PlayStation 2, dan PSP.

Untuk Dreamcast atau Sega CD, Anda memerlukan emulator untuk konsol itu. Mengonversi, mematch, atau mengenali ROM di ROM Weaver tidak berarti pemutar browser mendukungnya. [Dukungan emulator](../../reference/emulator-support.md) (bahasa Inggris) mencantumkan setiap konsol, format berkas, dan batasannya. Panduan khusus per konsol juga tersedia untuk [PlayStation 2](../../how-to/play-ps2-games-browser.md), [GameCube dan Wii](../../how-to/play-gamecube-wii-games-browser.md), serta [Nintendo 3DS](../../how-to/play-3ds-roms-browser.md) (bahasa Inggris).

## Muat ROM

1. Buka [Emulator ROM](https://rom-weaver.com/rom-emulator).
2. Letakkan ROM Anda di **Load a game**, atau pilih area itu untuk memilih berkas. ZIP atau 7z juga bisa—jika berisi beberapa gim, pilih satu. Lembar `.cue` dan berkas trek `.bin`-nya dihitung sebagai satu pilihan.
3. Bila pemutar menampilkan **Play**, pilih tombol itu.
4. Gunakan bilah kontrol di samping gim untuk menyimpan, memuat, atau membuka **Menu**. **Menu** menjeda gim; pilih **Resume** untuk kembali.

**Menu** memiliki bagian **Play**, **Save states**, **In-game save**, **Picture**, **Capture**, **Controls**, **Cheats**, dan **Core options**. **Find a setting** mencari di semua bagian itu.

Gim berhenti saat Anda beralih atau mengunci layar, lalu berlanjut saat Anda kembali. Jika Safari tetap bisu setelahnya, ketuk sekali. Di iPhone dan iPad, gim tetap bersuara dalam mode senyap.

CHD PlayStation, PlayStation 2, dan Mega Drive (Genesis) terbuka langsung tanpa ekstraksi. CHD untuk konsol lain, termasuk Saturn, diekstrak lebih dulu (sedangkan Sega CD atau Mega-CD tidak diputar di sini).

Jika memerlukan berkas latihan, buka [Emulator ROM terpandu](https://rom-weaver.com/rom-emulator?guide=play). Fitur itu memuat ROM NES homebrew kecil dari proyek ini.

## Uji hasil Terapkan

Untuk menguji ROM hasil patch secara online, kirim hasil **Terapkan** langsung ke pemutar browser:

1. Muat ROM dan patch Anda di [halaman Terapkan Patch](https://rom-weaver.com/apply-rom-patches).
2. Di **Opsi**, pertahankan **Buka Emulator setelah menambal** pada **Dengan tombol** (atau pilih **Otomatis**), lalu terapkan patch.
3. Pilih **Mainkan** setelah **Terapkan** selesai. Jika tombolnya dinonaktifkan karena platform tidak dapat diuji, gunakan emulator lain atau perangkat keras tujuan.
4. Mainkan cukup jauh untuk menguji bagian yang dipatch.
5. Kembali ke **Terapkan** dan unduh hasilnya jika Anda belum mengunduhnya.

**Buka Emulator setelah menambal** dapat membuka Emulator secara otomatis atau menyembunyikan tombolnya. **Terapkan** melewati pengujian otomatis untuk platform yang tidak didukung, dan tombol yang dinonaktifkan menyebut platform tersebut.

Uji emulator tidak membuktikan bahwa setiap bagian patch berfungsi. Simpan berkas asli yang bersih dan uji jalur penting di perangkat keras tujuan bila memungkinkan. Untuk memastikan berkas tepat yang diminta patch, gunakan [Checksum](../../how-to/checksum-roms-browser.md) atau [Kenali](../../how-to/identify-roms-browser.md) (keduanya bahasa Inggris); gim yang berhasil menyala tidak membuktikan checksum-nya.

## Save dan penyimpanan

ROM Weaver menyimpan dua jenis kemajuan: **save state** (potret instan emulator dari momen tepat Anda) dan **save dalam gim** (penyimpanan yang dibuat di dalam gim itu sendiri, sering disebut SRAM).

**Save** di bilah pemutar menyimpan save state ke slot kosong berikutnya. Saat kesembilan slot terisi, **Save** menggantikan slot yang bergaris tepi. Pilih **Load** untuk melihat slot sebagai gambar dan pilih satu untuk melompat kembali ke sana. **Undo** membatalkan penyimpanan, pemuatan, atau penghapusan.

Pesan dengan **Undo** tetap tampil sampai Anda menutupnya, melakukan hal lain yang dapat dibatalkan, atau menimpa slot yang dipulihkannya. **Undo** setelah memuat atau memulai ulang membuang kemajuan sejak saat itu.

Catatan: ROM Weaver 0.30.0 memperbarui mesin emulator (core)-nya, sehingga save state dari versi sebelumnya mungkin tidak dapat dimuat, meskipun save dalam gim tidak terpengaruh.

Di **Save states**, pilih nama slot untuk mengganti, mengunduh, atau menghapusnya. **Save here next** membuat **Save** berikutnya menulis di slot kosong itu. **Where you stopped** menyimpan posisi yang disimpan oleh **Stop** terakhir. **Load a state file** memuat state yang diunduh. Tombol pintas emulator memakai slot yang sama.

**In-game save** mencantumkan save terbaru dan menandai yang sedang dipakai. Pilih yang lebih lama untuk memulai ulang gim dari sana. **Saves to keep** menentukan jumlah yang disimpan daftar: 3, 5, 10, atau 20. Anda juga dapat mengekspor atau mengimpor berkas save di sana. PlayStation 2, PSP, GameCube, Wii, dan Nintendo 3DS tidak memiliki daftar ini: mereka menyimpan ke kartu bersama atau ke folder.

Save state dan SRAM tetap di browser ini. Setiap save memakai checksum SHA-1 ROM sebagai identitasnya; karena itu ROM yang sama menemukan save-nya meski berkasnya diganti nama. Cakram PlayStation, Saturn, atau GameCube juga menemukan save-nya setelah dikompres atau diekstrak, misalnya dari BIN ke CHD atau dari ISO ke RVZ. [ID save browser](../../reference/emulator-support.md#browser-save-ids) (bahasa Inggris) mencantumkan format yang berbagi save.

## Ekspor dan pulihkan save

Ekspor save sebelum menghapus data browser atau berpindah ke browser lain. Save dalam gim Nintendo 3DS disimpan dalam folder dan tidak muncul di **Emulator saves**.

1. Muat ROM di [halaman Emulator ROM](https://rom-weaver.com/rom-emulator).
2. Buat save state dari bilah pemutar, atau simpan di dalam gim.
3. Buka **Pengaturan**, lalu pilih **Saves & storage**. Di ponsel, buka **Menu** → **Penyimpanan**.
4. Temukan ROM di **Emulator saves**.
5. Pilih **Export** dan simpan berkas ZIP yang diunduh.

Untuk memulihkan save di browser yang memiliki ROM sama, buka **Pengaturan** → **Saves & storage**, pilih **Import save**, pilih ZIP hasil ekspor ROM Weaver, lalu pilih **Import**. Pastikan nama ROM dan SHA-1 muncul di **Emulator saves**, lalu muat ROM yang sama di Emulator. Save dalam gim dimuat otomatis; untuk save state, pilih **Load** di bilah pemutar, lalu gambar slotnya.

Cadangan mengganti save dalam gim hanya jika berisi save tersebut; jika hanya berisi save state, save dalam gim Anda tetap terjaga, dan slot yang tidak ada di cadangan tetap di perangkat ini. Saat dua save bentrok, salinan yang berkonflik disimpan terpisah dan slot yang lebih baru menang bila waktu penyimpanan tersedia.

**Saves & storage** juga menerima ekspor JSON tanpa kompresi yang lebih lama. Untuk mencadangkan semua gim, pilih **Export saves & settings** (atau **Export all saves** bila tidak ada pengaturan emulator khusus). Anda juga dapat meletakkan ZIP atau JSON hasil ekspor di halaman mana pun agar **Saves & storage** terbuka siap mengimpor.

## Layar penuh dan fitur lain

Pilih **Full** di bilah pemutar untuk masuk layar penuh, dan **Exit** untuk keluar. Dengan mouse, bilahnya melayang di atas gambar dan tersembunyi setelah 3 detik tanpa gerakan. Di iPhone dan iPad, tombol itu memakai pemutar selayar jendela karena Safari tidak menawarkan layar penuh untuk konten jenis ini. Pemutar sempit menampilkan lebih sedikit tombol; aksi lain ada di **Menu**.

Pilih **Choose another ROM** untuk mengganti gim saat ini. Pilih **Stop** di bilah pemutar untuk menghentikan gim. ROM Weaver menyimpan posisi dan save dalam gim, serta mempertahankan ROM: pilih **Resume** untuk kembali ke posisi yang sama atau **Start from the beginning** untuk memulai ulang. Setelah memuat ulang atau menutup halaman, tambahkan ROM yang sama untuk mendapatkan **Resume** lagi.

Gim terjeda yang lebih besar dari 128 MiB, seperti citra cakram, ditutup saat aksi lain dimulai, misalnya **Terapkan** atau **Kompres**. Gim itu juga ditutup jika Anda menambahkan lebih dari 1 GiB berkas sekaligus di halaman lain. Peringatan di halaman lain muncul saat gim seperti itu terjeda. Save dalam gim dipertahankan, tetapi kemajuan sejak penyimpanan terakhir hilang; muat gim lagi untuk melanjutkan.

## Main bersama teman

Dua orang dapat memainkan satu gim lewat internet. Gim berjalan di perangkat Anda. Teman Anda melihatnya sebagai video dan bermain sebagai pemain 2, jadi ia tidak memerlukan ROM. Ini fitur alfa dan mungkin tidak berfungsi di setiap perangkat atau jaringan.

1. Buka **Pengaturan** dan nyalakan **Aktifkan alat alfa**.
2. Mulai gim untuk dua pemain.
3. Pilih **Menu**. Di bawah **Play**, cari **Main bersama teman (alfa)** dan pilih **Undang**.
4. Kirim tautan di bawah pemutar kepada teman Anda. Biarkan halaman tetap terbuka dan terlihat: di latar belakang, gim dijeda.
5. Teman Anda membuka tautan dan memilih **Gabung**. Ia tidak perlu menyalakan alat alfa.

Pilih **Berhenti berbagi** untuk mengakhiri. Memulai ulang atau menghentikan gim juga memutus koneksi.

Jika tidak dapat terhubung, coba jaringan lain, misalnya Wi-Fi rumah. Sebagian jaringan seluler, kantor, dan hotel menolak koneksi langsung. [Playing with a friend](../../legal/privacy.md#playing-with-a-friend) (bahasa Inggris) menjelaskan data apa yang terlihat.

## MSU-1, server, dan penyimpanan

Emulator juga mendukung paket audio MSU-1 untuk gim Super Nintendo, menyalin save ke ROM hack, memuat save dari emulator lain, ROM dari folder lokal atau server Anda sendiri, serta penyimpanan ke server WebDAV. Fitur itu, pengaturan lain, dan cara mengatasi gim yang tidak mau menyala dijelaskan di [panduan lengkap](../../how-to/test-roms-in-browser.md) (bahasa Inggris).

Jika ruang atau memori penuh, tutup tab lain yang berat, kosongkan ruang disk, atau nonaktifkan **Simpan save emulator di perangkat ini** di **Pengaturan**. Save state dan SRAM baru tidak akan disimpan; yang sudah ada tetap di **Saves & storage** sampai Anda menghapusnya.
