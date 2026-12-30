# Compresser 3DS en Z3DS et ZCCI en ligne

Compressez des fichiers `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` dans votre navigateur. `.3ds` devient `.zcci` et `.app` devient `.zcxi`.

Les fichiers restent sur votre appareil.

<!-- START doctoc -->
## Table of contents

- [Ajouter le fichier Nintendo 3DS](#ajouter-le-fichier-nintendo-3ds)
- [Créer le fichier compressé](#cr%C3%A9er-le-fichier-compress%C3%A9)
- [Essayer avec une cartouche d'exemple](#essayer-avec-une-cartouche-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Ajouter le fichier Nintendo 3DS

1. Ouvrez [Compresser](https://rom-weaver.com/compress-files).
2. Ajoutez un fichier `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` dans **Entrées**, choisissez-le avec **Choisir un fichier Nintendo 3DS** sur cette page, ou déposez-le ici pour ouvrir Compresser avec ce fichier.
3. Retirez les autres fichiers avant de choisir le format de sortie.

Pour une ROM dans ZIP, 7z ou un fichier 3DS déjà compressé, ajoutez ce fichier à Compresser. Sélectionnez la ROM, puis **Ajouter 1 fichier**.

## Créer le fichier compressé

1. Dans **Sortie**, choisissez **Z3DS**.
2. Saisissez le nom de sortie sans son extension.
3. Gardez le niveau de compression par défaut, ou ouvrez **Options** pour le modifier.
4. Sélectionnez **Compresser et télécharger** et attendez le résultat.
5. Le fichier compressé se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez le bouton **Télécharger**.

L'option Z3DS couvre tous les sous-types 3DS pris en charge. Par exemple, une entrée `.cia` produit `.zcia`, tandis que `.3dsx` produit `.z3dsx`.

Gardez l'extension attribuée par Compresser. La [référence des noms Z3DS](../../reference/formats.md#z3ds-filename-variants) liste chaque correspondance.

Si Z3DS est indisponible, vérifiez l'extension d'entrée et gardez un seul fichier dans **Entrées**. Changer une extension ne convertit pas le contenu, et la compression Z3DS échoue pour un fichier qui n'est pas du contenu 3DS.

## Essayer avec une cartouche d'exemple

Extrayez [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) pour obtenir `practice-cartridge.cci`, une image de cartouche synthétique de 1 048 576 octets. Ajoutez-la à Compresser et choisissez **Z3DS**. La sortie est `practice-cartridge.zcci`.

Extrayez votre nouveau fichier et vérifiez à nouveau le CCI. Son SHA-1 est `71a452b2343241da261b0efb08603f1a9b1e3c1c` les deux fois, car Z3DS est sans perte.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **Z3DS** manque dans **Sortie** | Gardez un fichier dans **Entrées** et vérifiez que son extension figure dans [la liste ci-dessus](#ajouter-le-fichier-nintendo-3ds). |
| La compression échoue | Le fichier n'est pas du contenu 3DS, quel que soit son nom. Récupérez à nouveau le fichier d'origine. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Vérifier le résultat

Testez le fichier compressé dans un émulateur qui prend en charge son sous-type Z3DS. Gardez l'original jusqu'à ce que vous vérifiiez le résultat.

Pour vérifier les octets non compressés, [extrayez le fichier compressé](extract-z3ds-browser.md). Comparez sa somme avec l'original dans [Checksum](https://rom-weaver.com/file-checksum).

Gardez assez d'espace libre pour l'original et la sortie compressée. La compression ne déchiffre pas une ROM et ne convertit pas un paquet CIA en image de cartouche. Pour en convertir un, suivez [CIA vers CCI](convert-cia-to-cci-browser.md).

Pour modifier d'abord le jeu, [patchez la ROM 3DS](../../how-to/patch-3ds-roms-browser.md) ; Appliquer peut l'enregistrer compressée.

[Choisir un format de compression](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) explique la compatibilité Z3DS. Pour les disques GameCube et Wii, utilisez [ISO vers RVZ](convert-to-rvz-browser.md).
