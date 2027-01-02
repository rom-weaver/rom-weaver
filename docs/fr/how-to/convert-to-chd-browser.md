# Convertir ISO ou BIN/CUE en CHD en ligne

Compressez des images de disque ISO, BIN/CUE ou GDI en CHD localement dans votre navigateur. Votre disque reste sur votre appareil, sans envoi ni compte.

<!-- START doctoc -->
## Table of contents

- [Ajouter le disque](#ajouter-le-disque)
- [Créer le CHD](#cr%C3%A9er-le-chd)
- [Convertir un disque BIN/CUE en CHD](#convertir-un-disque-bincue-en-chd)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier la compatibilité et l'espace](#v%C3%A9rifier-la-compatibilit%C3%A9-et-lespace)

<!-- END doctoc -->

## Ajouter le disque

Pour commencer directement ici, sélectionnez **Choisir un disque ISO ou CUE/BIN** sur cette page, ou déposez les fichiers de votre disque sur la page. Ce sélecteur filtre les fichiers `.iso`, `.cue` et `.bin`. Pour un disque `.gdi`, déposez le `.gdi` et tous ses fichiers de pistes sur cette page, ou ajoutez-les directement dans Compresser.

1. Ouvrez [Compresser](https://rom-weaver.com/compress-files?output=chd).
2. Ajoutez votre `.iso`, ou ajoutez la feuille `.cue` ou `.gdi` avec chaque fichier de piste qu'elle liste.
3. Gardez uniquement les fichiers de ce disque dans **Entrées**.

Vous pouvez aussi ajouter directement une archive `.zip` ou `.7z` sans la décompresser d'abord. Sélectionnez l'ISO ou l'ensemble CUE/BIN complet à l'intérieur, puis sélectionnez **Ajouter 1 fichier** (ou **Ajouter 2 fichiers**, etc.).

Si vous ajoutez un seul fichier `.bin`, Compresser demande sa feuille `.cue` et tout autre fichier de piste. Une fois tous les fichiers nécessaires dans **Entrées**, Compresser sélectionne `.chd` automatiquement, sauf si vous avez déjà choisi un autre format.

Pour un CD avec musique ou dialogues, veillez à inclure toutes les pistes audio. Voir [Convertir un disque BIN/CUE en CHD](#convertir-un-disque-bincue-en-chd) ci-dessous.

## Créer le CHD

1. Dans **Sortie**, vérifiez que `.chd` est sélectionné dans la liste déroulante de format.
2. Gardez le nom devant `.chd`, ou saisissez un nouveau nom sans l'extension.
3. Gardez les réglages par défaut, ou ouvrez **Options** pour ajuster la compression.
4. Sélectionnez **Compresser et télécharger** et attendez la fin de l'opération.
5. Votre fichier `.chd` se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez **Download again** (ou le bouton de téléchargement du fichier).

CHD ne fonctionne qu'avec des images complètes de CD, GD-ROM Dreamcast ou DVD, pas avec des fichiers de cartouche ni des fichiers `.bin` renommés. **Sortie** ne propose `.chd` que lorsque **Entrées** contient un disque compatible. Les autres entrées proposent `.zip` ou `.7z` (et `.rvz` pour les disques GameCube ou Wii, même rognés).

Pour les images de disque dur ou `.bin` brutes, choisissez plutôt `.chd` comme sortie d'**Appliquer** ou **Weave**. Pour d'autres types d'entrées, voir [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) et la [référence des formats](../../reference/formats.md#container-and-compression-formats).

## Convertir un disque BIN/CUE en CHD

Une feuille cue (`.cue`) est un fichier texte brut qui liste les noms et l'ordre des pistes d'un disque. Un dump CD à deux pistes ressemble souvent à ceci :

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Ajoutez les trois fichiers dans **Entrées** et choisissez `.chd`. Saisissez `game` comme nom de sortie, puis sélectionnez **Compresser et télécharger**. Les deux pistes sont regroupées dans `game.chd`.

Si la feuille cue ne liste qu'un seul fichier `.bin`, ajoutez seulement ce `.bin` et le `.cue`.

Si `.chd` manque dans **Sortie**, vérifiez les fichiers dans **Entrées**.

- Ajoutez chaque fichier de piste listé dans la feuille cue.
- Rétablissez pour toute piste renommée le nom exact indiqué dans le fichier `.cue` (la casse et les dossiers n'ont pas d'importance).
- Si deux pistes partagent un nom de base, renommez-les et ouvrez le fichier `.cue` dans le Bloc-notes ou TextEdit pour mettre à jour les noms `.bin` listés afin qu'ils correspondent.
- Retirez toute feuille `.cue` en trop ou tout fichier non listé par la feuille.
- Ajoutez la feuille `.cue` si vous n'avez ajouté qu'un fichier `.bin`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| `.chd` manque dans **Sortie** | Pour un CD, vérifiez la [feuille cue et ses pistes](#convertir-un-disque-bincue-en-chd). Pour une ISO ou un BIN seul, le fichier doit être une image de disque complète (un nombre entier de secteurs de 2048 ou 2352 octets) et passer la vérification de disque dans la [référence des formats](../../reference/formats.md#container-and-compression-formats). Renommer un `.bin` en `.iso` ne le convertit pas. |
| Un `.bin` ne propose que `.zip` et `.7z` | Ajoutez sa feuille `.cue`. Les fichiers `.bin` de cartouche ne peuvent pas devenir un CHD. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set). |

## Vérifier la compatibilité et l'espace

CHD réduit la taille des fichiers de disque tout en conservant toute la disposition du disque. La prise en charge par les émulateurs varie selon la console et la version de l'émulateur.

Laissez de l'espace libre sur votre appareil pour les fichiers source, l'espace de travail du navigateur, le fichier de sortie et le téléchargement. Les limites de stockage et la mémoire du navigateur varient selon l'appareil, et le gain de place n'est pas garanti. En cas d'erreurs répétées de mémoire ou de stockage, utilisez [la compression native](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set).

Avant de supprimer votre disque d'origine, testez le `.chd` dans votre émulateur. Vous pouvez aussi l'extraire et comparer les sommes de contrôle ISO DVD (empreintes numériques) dans [Checksum de fichier](https://rom-weaver.com/file-checksum). Ne comparez les sommes de pistes CD que lorsque les deux copies utilisent la même disposition de pistes (un `.bin` combiné contre des fichiers `.bin` séparés par piste).

Pour tester d'abord le processus sans risque, essayez le [tutoriel du disque synthétique](../../tutorials/patch-compressed-disc.md). Pour patcher un jeu PS2 avant de compresser, [patchez le disque](../../how-to/patch-ps2-games-browser.md) et choisissez `.chd` en sortie.

Pour décompresser un CHD plus tard, suivez [Convertir CHD en ISO, BIN/CUE ou GDI](extract-chd-browser.md). [Choisir un format de compression](../../explanation/compression-formats.md) compare CHD avec RVZ et les archives.
