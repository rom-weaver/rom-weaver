# Cara mengedit save Pokémon online

Edit save Pokémon di browser Anda dan unduh salinan dengan checksum yang sudah diperbaiki secara otomatis. Berkas asli Anda tetap tidak berubah.

Checksum adalah kode verifikasi yang diperiksa gim untuk mendeteksi kerusakan save. Alat ini berfungsi dengan gim utama dari Red dan Blue hingga Omega Ruby dan Alpha Sapphire. Generasi I sampai III dan V mengedit pelatih, uang, dan lencana. Generasi IV mengedit ID pelatih, jenis kelamin, uang, dan lencana (bukan nama pelatih). Generasi VI hanya mengedit uang, Battle Points, dan Poké Miles. [Lihat gim yang didukung](#gim-apa-yang-didukung).

Anda memerlukan berkas save normal di dalam gim, biasanya `.sav` atau `.srm`. Save state cepat milik emulator tidak berfungsi.

<!-- START doctoc -->
## Table of contents

- [Edit save](#edit-save)
- [Uji save hasil edit](#uji-save-hasil-edit)
- [Bisakah saya mengedit save ROM hack?](#bisakah-saya-mengedit-save-rom-hack)
- [Yang Anda perlukan](#yang-anda-perlukan)
- [Gim apa yang didukung?](#gim-apa-yang-didukung)
- [Terkait](#terkait)

<!-- END doctoc -->

## Edit save

1. Buka [Editor Save](https://rom-weaver.com/rom-save-editor) dan tambahkan berkas save Anda. Memainkannya di Emulator di sini? [Buka dari sana](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (bahasa Inggris).
2. Pilih gim bila editor bertanya. Red dan Blue berbagi satu tata letak. Begitu juga Gold dan Silver, Ruby dan Sapphire, serta FireRed dan LeafGreen.
3. Periksa lencana status save (seperti **Save data checks out** atau **Valid with warnings**) serta peringatan apa pun. Jika memblokir pengeditan atau menampilkan **Save data is damaged**, pulihkan cadangan yang masih berfungsi.
4. Gunakan **Cari properti** untuk mencari kolom, misalnya uang atau lencana, lalu ubah nilainya.
5. Pilih **Pratinjau perubahan**, lalu **Tulis salinan yang diedit**. Ini membuat berkasnya dan memulai unduhan bila browser mengizinkannya. Jika tidak terunduh otomatis, pilih **Unduh salinan yang diedit**.

Editor memperbarui checksum save secara otomatis agar gim tetap menerimanya. Berkas tetap di perangkat Anda.

## Uji save hasil edit

Muat salinan yang diedit di emulator Anda. Atau pilih **Pilih ROM dan uji** untuk memainkannya di browser. [Menguji salinan hasil edit](../../how-to/edit-game-saves.md#test-the-edited-copy) (bahasa Inggris) membahas keduanya.

## Bisakah saya mengedit save ROM hack?

Editor hanya mencantumkan gim ritel resmi. Save ROM hack hanya terbuka jika lolos pemeriksaan gim ritelnya. Kalaupun terbuka, hack dapat menyimpan data di lokasi yang berbeda. Selalu uji salinan hasil edit sebelum mengandalkannya.

## Yang Anda perlukan

- Berkas save normal di dalam gim (biasanya berkas `.sav` atau `.srm` dari emulator Anda). Save state cepat milik emulator tidak berfungsi.
- Untuk gim Nintendo DS, berkas `.sav` polos 512 KiB atau berkas `.dsv` DeSmuME.
- Untuk gim Game Boy Advance, save perangkat cheat GameShark SP (`.sps`, `.xps`, atau `.gsv`) juga dapat dibuka. Salinan hasil edit mempertahankan format itu.
- Untuk gim Nintendo 3DS, berkas save `main` yang sudah didekripsi dan diekspor dengan pengelola save 3DS seperti Checkpoint (bukan disalin langsung dari kartu SD 3DS). Berkas X dan Y berukuran 415.232 bita; berkas Omega Ruby dan Alpha Sapphire berukuran 483.328 bita.

## Gim apa yang didukung?

- Game Boy: Red, Blue, dan Yellow.
- Game Boy Color: Gold, Silver, dan Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed, dan LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, dan White 2.
- Nintendo 3DS: X, Y, Omega Ruby, dan Alpha Sapphire.

Profil ini dibuat untuk gim versi ritel berbahasa Inggris. Anda tidak dapat mengubah Pokémon di tim maupun di kotak PC. Periksa [Kolom yang dapat diedit](../../reference/save-editor.md#editable-fields) (bahasa Inggris) untuk melihat apa yang dapat diedit di setiap generasi, seperti item atau penanda Pokédex. Generasi IV tidak memiliki kolom Pokédex atau inventaris, dan Generasi V tidak memiliki kolom Pokédex.

Gim Mystery Dungeon, Pokémon Trading Card Game, dan Pokémon Snap memiliki profil sendiri. Begitu juga gim GameCube Pokémon Colosseum, Pokémon XD, dan Pokémon Box. Lihat [Gim menurut platform](../../reference/save-editor.md#games-by-platform) (bahasa Inggris).

## Terkait

- [Cara memakai editor save online](../../how-to/edit-game-saves.md) (bahasa Inggris): pengenalan, pemeriksaan keamanan, dan cadangan untuk setiap gim yang didukung.
- [Dukungan Save Editor](../../reference/save-editor.md) (bahasa Inggris): kolom, pengenalan, dan aturan keamanan untuk setiap generasi.
- [Edit save gim lewat CLI](../../how-to/cli-save.md) (bahasa Inggris): pengeditan yang sama lewat terminal.
