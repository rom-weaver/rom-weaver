# Cara mengedit save Pokémon online

Edit save Pokémon (Generasi I hingga VI). Generasi I hingga V mengubah pelatih, uang, dan lencana; Generasi VI mengubah uang, poin pertarungan, dan Poké Miles.

Antarmuka aplikasi belum tersedia dalam bahasa Indonesia. Karena itu, nama tombol di bawah ini ditulis dalam bahasa Inggris seperti yang tampil di layar.

<!-- START doctoc -->
## Table of contents

- [Gim apa yang didukung?](#gim-apa-yang-didukung)
- [Yang Anda perlukan](#yang-anda-perlukan)
- [Edit save](#edit-save)
- [Uji save hasil edit](#uji-save-hasil-edit)
- [Bisakah saya mengedit save ROM hack?](#bisakah-saya-mengedit-save-rom-hack)
- [Terkait](#terkait)

<!-- END doctoc -->

## Gim apa yang didukung?

- Game Boy: Red, Blue, dan Yellow.
- Game Boy Color: Gold, Silver, dan Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed, dan LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, dan White 2.
- Nintendo 3DS: X, Y, Omega Ruby, dan Alpha Sapphire.

Untuk gim ini, editor membaca tata letak ritel berbahasa Inggris. Editor tidak dapat mengubah Pokémon di tim maupun di kotak. [Kolom yang dapat diedit](../../reference/save-editor.md#editable-fields) (bahasa Inggris) mencantumkan apa yang disediakan setiap generasi. Generasi IV tidak memiliki kolom Pokédex atau inventaris. Generasi VI hanya memiliki uang, poin pertarungan, dan Poké Miles.

Gim Pokémon Mystery Dungeon, Pokémon Trading Card Game, dan Pokémon Snap memiliki profil sendiri. Begitu juga gim GameCube Pokémon Colosseum, Pokémon XD, dan Pokémon Box. Lihat [Gim menurut platform](../../reference/save-editor.md#games-by-platform) (bahasa Inggris).

## Yang Anda perlukan

- Save baterai gim, biasanya berkas `.sav` atau `.srm` dari emulator Anda. Save state emulator tidak berfungsi.
- Untuk gim Nintendo DS, save mentah 512 KiB atau `.dsv` DeSmuME.
- Untuk gim Game Boy Advance, ekspor GameShark SP (`.sps`, `.xps`, atau `.gsv`) juga dapat dibuka. Salinan hasil edit mempertahankan pembungkus itu.
- Untuk gim Nintendo 3DS, berkas save `main` yang sudah didekripsi. X dan Y memakai 415.232 bita. Omega Ruby dan Alpha Sapphire memakai 483.328 bita.

## Edit save

Untuk membuka save dari Emulator bawaan, atau memilih gim sebelum menambahkan berkas, lihat [Cara lain membuka save](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (bahasa Inggris).

1. Buka [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Tambahkan berkas save.
3. Pilih gim bila editor bertanya. Red dan Blue berbagi satu tata letak. Begitu juga Gold dan Silver, Ruby dan Sapphire, serta FireRed dan LeafGreen.
4. Periksa hasil integritas. Jika pemeriksaan memblokir pengeditan, pulihkan cadangan yang diketahui baik.
5. Gunakan **Find a property** untuk menemukan kolom, misalnya uang atau lencana.
6. Ubah kolomnya, lalu pilih **Preview changes**.
7. Pilih **Write edited copy**. Jika berkas tidak tersimpan, pilih **Download edited copy**.

Editor memperbaiki checksum save. Berkas asli Anda tidak berubah.

## Uji save hasil edit

Muat salinan di emulator Anda, atau pilih **Choose ROM and test** untuk memainkannya di browser. [Menguji salinan hasil edit](../../how-to/edit-game-saves.md#test-the-edited-copy) (bahasa Inggris) membahas keduanya.

## Bisakah saya mengedit save ROM hack?

Editor hanya mencantumkan gim ritel. Save hack hanya terbuka jika lolos pemeriksaan gim ritelnya. Lolosnya pemeriksaan itu tidak membuktikan bahwa hack memakai lokasi data yang sama. Uji salinan hasil edit sebelum mengandalkannya.

## Terkait

- [Cara memakai editor save online](../../how-to/edit-game-saves.md) (bahasa Inggris): pengenalan, pemeriksaan keamanan, dan cadangan untuk setiap gim yang didukung.
- [Dukungan Save Editor](../../reference/save-editor.md) (bahasa Inggris): kolom, pengenalan, dan aturan integritas untuk setiap generasi.
- [Edit save gim lewat CLI](../../how-to/cli-save.md) (bahasa Inggris): pengeditan yang sama lewat terminal.
