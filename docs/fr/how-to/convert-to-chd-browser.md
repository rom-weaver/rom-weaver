# Convertir ISO ou BIN/CUE en CHD en ligne

Compressez des images de disque ISO ou BIN/CUE en CHD localement dans votre navigateur. Utilisez ce convertisseur CHD sans envoi ni compte.

<!-- START doctoc -->
## Table of contents

- [Ajouter le disque](#ajouter-le-disque)
- [Créer le CHD](#cr%C3%A9er-le-chd)
- [Convertir un disque BIN/CUE en CHD](#convertir-un-disque-bincue-en-chd)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier la compatibilité et l'espace](#v%C3%A9rifier-la-compatibilit%C3%A9-et-lespace)

<!-- END doctoc -->

## Ajouter le disque

1. Ouvrez [Compresser](https://rom-weaver.com/compress-files?output=chd).
2. Ajoutez le `.iso`, ou le `.cue` ou `.gdi` avec toutes les pistes référencées.
3. Gardez uniquement les fichiers de ce disque dans **Entrées**.

Sur cette page, utilisez **Choisir un disque ISO ou CUE/BIN**, ou déposez le disque ici. Une ISO, ou une feuille cue avec toutes les pistes qu'elle nomme, ouvre Compresser. **CHD** est sélectionné dès que les fichiers permettent d'en créer un. Il en va de même lorsque vous ouvrez Compresser depuis les liens de cette page. Un autre choix de **Sortie** de votre part est conservé.

Un seul `.bin` ouvre aussi Compresser. L'application demande sa feuille `.cue` et toutes les autres pistes. **CHD** est sélectionné dès qu'elles sont toutes ajoutées.

Pour un CD, incluez les pistes audio. Voir [Convertir un disque BIN/CUE en CHD](#convertir-un-disque-bincue-en-chd).

Pour une ISO ou un BIN seul, **CHD** exige des secteurs entiers de 2048 ou 2352 octets. Un BIN seul doit aussi passer la [vérification de contenu CD](../../reference/formats.md#container-and-compression-formats). Un BIN de cartouche ne propose que **ZIP** et **7z**. Renommer BIN en ISO ne convertit pas les secteurs.

Si la taille de l'ISO échoue à cette vérification, vous pouvez tout de même choisir **ZIP** ou **7z**. Les images GameCube et Wii reconnues proposent aussi **RVZ**, même rognées.

**Compresser** ne crée des CHD qu'à partir d'images CD, GD-ROM et DVD. Les autres extensions d'image de disque peuvent aller dans des archives **ZIP** ou **7z**.

Pour les images de disque dur ou BIN brut, choisissez **CHD** comme sortie d'**Appliquer** ou **Weave**. Pour d'autres entrées, voir [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) et la [référence des formats](../../reference/formats.md).

## Créer le CHD

1. Dans **Sortie**, choisissez **CHD**.
2. Gardez le nom devant `.chd` ou saisissez un nouveau nom sans extension.
3. Gardez les codecs par défaut, ou ouvrez **Options** pour modifier les réglages de compression.
4. Sélectionnez **Compresser et télécharger** et attendez le résultat.
5. Le fichier `.chd` se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez le bouton **Télécharger**.

Le sélecteur de sortie ne propose CHD que pour des entrées de disque compatibles. Changer une extension ne convertit pas le disque.

Pour une image dans ZIP ou 7z, ajoutez l'archive à Compresser. Sélectionnez l'ISO ou l'ensemble CUE/BIN complet, puis sélectionnez **Ajouter N fichiers**.

## Convertir un disque BIN/CUE en CHD

Un dump CD comporte souvent une feuille `.cue` et un fichier `.bin` par piste. Un disque à deux pistes ressemble à ceci :

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Ajoutez les trois fichiers dans **Entrées** et choisissez **CHD**. Saisissez `game` comme nom de sortie, puis sélectionnez **Compresser et télécharger**. Les deux pistes se téléchargent dans `game.chd`.

Si la feuille nomme un seul `.bin`, ajoutez seulement ce fichier et le `.cue`.

La feuille cue nomme et ordonne les pistes. Si **CHD** manque, vérifiez les fichiers dans **Entrées**.

- Ajoutez chaque piste nommée par la feuille cue.
- Rétablissez le nom indiqué dans la feuille pour toute piste renommée. La correspondance ignore la casse et les dossiers.
- Renommez les pistes qui partagent un nom de base et mettez la feuille à jour.
- Retirez une seconde feuille et tout fichier que la feuille ne nomme pas.
- Ajoutez le `.cue` lorsque vous n'avez ajouté qu'un `.bin`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **CHD** manque dans **Sortie** | Pour un CD, vérifiez la [feuille cue et ses pistes](#convertir-un-disque-bincue-en-chd). Pour une ISO, la taille doit être un nombre entier de secteurs de 2048 ou 2352 octets : une copie incomplète peut échouer. |
| Un `.bin` ne propose que **ZIP** et **7z** | Ajoutez sa feuille `.cue`. Un BIN de cartouche ne peut pas devenir un CHD. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set). |

## Vérifier la compatibilité et l'espace

CHD peut réduire l'espace du disque tout en conservant sa disposition. La prise en charge par les émulateurs varie selon le système et la version.

Prévoyez de l'espace pour la source, les pistes intermédiaires, la sortie et le téléchargement. Les quotas et la mémoire du navigateur varient selon l'appareil ; les gains de compression ne sont pas garantis. En cas d'erreurs mémoire/espace répétées, utilisez [la compression native](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set).

Avant de supprimer les sources, extrayez le CHD et testez-le dans votre émulateur. Comparez les sommes des ISO DVD avec [Checksum](https://rom-weaver.com/file-checksum) ; ne comparez les pistes CD qu'avec des dispositions découpées ou fusionnées identiques. Le [tutoriel du disque synthétique](../../tutorials/patch-compressed-disc.md) fournit des octets connus pour s'entraîner.

Pour modifier d'abord un jeu PS2, [patchez le disque](../../how-to/patch-ps2-games-browser.md) ; Appliquer peut l'enregistrer en CHD.

Pour l'inverse, suivez [Convertir CHD en ISO, BIN/CUE ou GDI](extract-chd-browser.md). [Choisir un format de compression](../../explanation/compression-formats.md) compare CHD avec RVZ et les archives.
