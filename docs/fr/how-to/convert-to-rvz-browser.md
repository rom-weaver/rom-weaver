# Convertir ISO en RVZ en ligne

Compressez une image de disque GameCube ou Wii en RVZ localement dans votre navigateur. Votre jeu reste sur votre appareil, sans envoi ni compte.

<!-- START doctoc -->
## Table of contents

- [Ajouter l'ISO](#ajouter-liso)
- [Créer le RVZ](#cr%C3%A9er-le-rvz)
- [Essayer avec un disque d'exemple](#essayer-avec-un-disque-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Ajouter l'ISO

Pour commencer directement ici, sélectionnez **Choisir un fichier ISO** sur cette page, ou déposez votre fichier sur la page.

1. Ou ouvrez [Compresser](https://rom-weaver.com/compress-files) et ajoutez un fichier GameCube ou Wii `.iso`, `.gcm` ou `.wbfs` dans **Entrées**.
2. Retirez tout fichier en trop pour ne laisser que ce disque dans **Entrées**.

Utilisez une véritable image de disque GameCube ou Wii. Renommer le fichier d'une autre console en `.iso` ne lui permettra pas de devenir un RVZ.

Compresser prend un fichier `.wbfs` entier non découpé. Si votre jeu est découpé en `.wbfs`, `.wbf1` et parties suivantes pour un lecteur FAT32, [extrayez-le d'abord en ISO](../../how-to/convert-wbfs-to-iso-browser.md#extract-the-iso).

Si votre disque est dans un fichier `.zip`, `.7z` ou `.wbfs`, ajoutez ce fichier à Compresser, sélectionnez l'entrée du disque, puis sélectionnez **Ajouter 1 fichier**.

## Créer le RVZ

1. Dans **Sortie**, choisissez `.rvz` dans la liste déroulante de format.
2. Gardez le nom de sortie ou saisissez un nouveau nom sans l'extension.
3. Gardez les réglages **Options** par défaut (recommandé pour la plupart des utilisateurs), ou ouvrez **Options** pour ajuster le niveau de compression ou la taille de bloc.
4. Sélectionnez **Compresser et télécharger** et attendez la fin de l'opération.
5. Votre fichier `.rvz` se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez **Download again** (ou le bouton de téléchargement du fichier).

Si `.rvz` manque dans **Sortie**, vérifiez que **Entrées** ne contient qu'un seul disque GameCube ou Wii. Plusieurs fichiers proposent plutôt des formats d'archive (`.zip` ou `.7z`). Une `.iso` d'une autre console, comme un DVD PS2 ou un disque PC, ne proposera pas `.rvz`.

Gardez cet onglet ouvert jusqu'à la fin de la compression et du téléchargement. Pour arrêter plus tôt, sélectionnez le bouton d'annulation sur la barre de progression.

## Essayer avec un disque d'exemple

[Extrayez](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) pour obtenir `practice-disc.iso` (`1 048 576` octets). C'est un petit fichier de test, pas un jeu jouable : il ne démarrera donc pas dans un émulateur.

Ajoutez `practice-disc.iso` à Compresser et choisissez `.rvz`. Extrayez votre nouveau `.rvz` en ISO et vérifiez sa somme de contrôle SHA-1 (empreinte numérique) : elle est `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` les deux fois, car RVZ est sans perte.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| `.rvz` manque dans **Sortie** | Gardez un seul `.iso`, `.gcm` ou `.wbfs` entier dans **Entrées**. Il doit contenir un disque GameCube ou Wii, quel que soit son nom de fichier. |
| Le disque vient d'une autre console | Utilisez [CHD](convert-to-chd-browser.md) pour une image CD ou DVD. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Vérifier le résultat

Ouvrez le fichier `.rvz` dans Dolphin ou un autre émulateur prenant en charge RVZ. Gardez votre ISO d'origine jusqu'à ce que vous testiez le nouveau fichier.

Pour vérifier qu'aucune donnée du jeu n'a changé, [décompressez le RVZ en ISO](convert-rvz-to-iso-browser.md). Comparez la somme de cette ISO avec votre ISO d'origine dans [Checksum de fichier](https://rom-weaver.com/file-checksum).

Laissez assez d'espace libre sur votre appareil pour l'ISO et la sortie compressée. La taille finale dépend du jeu et des réglages. (Si vous ajustez **Taille de bloc** dans **Options**, la valeur par défaut est `131072` octets et accepte des puissances de deux de `32768` à `1073741824` octets, comme `65536` ou `1048576`.)

Pour appliquer d'abord un mod ou une traduction, [patchez le disque GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) et enregistrez-le en `.rvz`.

[Choisir un format de compression](../../explanation/compression-formats.md) compare RVZ avec CHD et Z3DS. Pour d'autres disques, utilisez le [convertisseur CHD](convert-to-chd-browser.md), y compris pour [BIN/CUE en CHD](convert-to-chd-browser.md#convertir-un-disque-bincue-en-chd).
