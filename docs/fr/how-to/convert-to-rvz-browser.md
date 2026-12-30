# Convertir ISO en RVZ en ligne

Compressez une ISO GameCube ou Wii en RVZ localement dans votre navigateur. Utilisez ce convertisseur RVZ sans envoi ni compte.

<!-- START doctoc -->
## Table of contents

- [Ajouter l'ISO](#ajouter-liso)
- [Créer le RVZ](#cr%C3%A9er-le-rvz)
- [Essayer avec un disque d'exemple](#essayer-avec-un-disque-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Ajouter l'ISO

1. Ouvrez [Compresser](https://rom-weaver.com/compress-files).
2. Ajoutez un fichier GameCube ou Wii `.iso`, `.gcm` ou `.wbfs` dans **Entrées**. Vous pouvez aussi le choisir avec **Choisir un fichier ISO** sur cette page ou le déposer ici pour ouvrir Compresser avec ce fichier.
3. Retirez les autres fichiers avant de choisir le format de sortie.

Utilisez une image de disque GameCube ou Wii valide. Renommer l'image d'une autre console en `.iso` ne la rend pas compatible avec RVZ.

Compresser prend un fichier `.wbfs` entier. Si le vôtre est découpé en `.wbf1` et parties suivantes, [extrayez-le d'abord en ISO](../../how-to/extract-files-browser.md).

Pour un disque dans ZIP, 7z ou un autre conteneur pris en charge, ajoutez le conteneur à Compresser. Sélectionnez l'image de disque, puis **Ajouter 1 fichier**.

## Créer le RVZ

1. Dans **Sortie**, choisissez **RVZ**.
2. Saisissez le nom de sortie sans son extension.
3. Gardez les réglages de compression par défaut, ou ouvrez **Options** pour changer le niveau ou la taille de bloc.
4. Sélectionnez **Compresser et télécharger** et attendez le résultat.
5. Le fichier `.rvz` se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez le bouton **Télécharger**.

La taille de bloc est de 131072 octets par défaut. Saisissez une puissance de deux entre 32768 et 1073741824 octets, par exemple 32768, 65536 ou 1048576. Les valeurs invalides affichent une erreur avant le début de la compression.

Si RVZ est indisponible, vérifiez que **Entrées** ne contient qu'une image de disque compatible. Plusieurs fichiers proposent plutôt une sortie d'archive. Une `.iso` que rom-weaver ne reconnaît pas comme disque GameCube ou Wii, par exemple une image DVD, ne propose pas RVZ.

Gardez la page ouverte jusqu'à la fin de la compression et du téléchargement. Pour arrêter la compression, utilisez le contrôle d'annulation de la barre de progression.

## Essayer avec un disque d'exemple

Extrayez [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) pour obtenir `practice-disc.iso`, une image GameCube synthétique de 1 048 576 octets. Ajoutez l'ISO à Compresser et choisissez **RVZ**.

Extrayez votre nouveau RVZ et vérifiez à nouveau l'ISO. Son SHA-1 est `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` les deux fois, car RVZ est sans perte.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **RVZ** manque dans **Sortie** | Gardez un `.iso`, `.gcm` ou `.wbfs` dans **Entrées**. Il doit contenir un disque GameCube ou Wii, quel que soit son nom. |
| Le disque vient d'une autre console | Utilisez [CHD](convert-to-chd-browser.md) pour une image CD ou DVD. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Vérifier le résultat

Ouvrez le RVZ dans un émulateur qui prend en charge RVZ pour votre console. Gardez l'ISO d'origine jusqu'à ce que vous vérifiiez le résultat.

Pour comparer les octets non compressés, [décompressez le RVZ en ISO](convert-rvz-to-iso-browser.md). Comparez la somme de cette ISO avec l'originale dans [Checksum](https://rom-weaver.com/file-checksum).

Gardez assez d'espace libre pour l'ISO et la sortie compressée. La taille résultante dépend du contenu du disque et des réglages de compression.

Pour modifier d'abord le jeu, [patchez le disque GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) ; Appliquer peut l'enregistrer en RVZ.

[Choisir un format de compression](../../explanation/compression-formats.md) compare RVZ avec CHD et Z3DS. Pour d'autres disques, utilisez le [convertisseur CHD](convert-to-chd-browser.md), y compris pour [BIN/CUE en CHD](convert-to-chd-browser.md#convertir-un-disque-bincue-en-chd).
