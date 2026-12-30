# Décompresser Z3DS ou ZCCI en CCI en ligne

Pour les dumps de cartouche, renommez `.3ds` en `.cci` ou inversement. [Convertissez un `.cia` déchiffré en `.cci`](convert-cia-to-cci-browser.md). Décompressez `.z3ds` ou `.zcci` ici sans envoi.

<!-- START doctoc -->
## Table of contents

- [Décompresser le fichier Nintendo 3DS](#d%C3%A9compresser-le-fichier-nintendo-3ds)
- [Essayer avec une cartouche d'exemple](#essayer-avec-une-cartouche-dexemple)
- [Vérifier le nom du fichier extrait](#v%C3%A9rifier-le-nom-du-fichier-extrait)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat et l'espace](#v%C3%A9rifier-le-r%C3%A9sultat-et-lespace)

<!-- END doctoc -->

## Décompresser le fichier Nintendo 3DS

1. Ouvrez [Extraire](https://rom-weaver.com/extract-files).
2. Ajoutez un fichier `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` dans **Archive**, choisissez-le avec **Choisir un fichier Z3DS** sur cette page, ou déposez-le ici pour ouvrir Extraire avec ce fichier.
3. Attendez que le fichier non compressé apparaisse dans **Fichiers**.
4. Gardez ce fichier sélectionné, puis choisissez **Télécharger 1 fichier**.
5. Enregistrez le téléchargement avant d'ajouter un autre fichier compressé.

Gardez la page ouverte jusqu'à la fin de l'extraction et du téléchargement. Pour arrêter l'extraction, utilisez le contrôle d'annulation de la barre de progression.

Si votre fichier compressé est dans ZIP ou 7z, vous pouvez ajouter cette archive à la place. Extraire ouvre aussi les conteneurs pris en charge qu'elle contient.

## Essayer avec une cartouche d'exemple

Enregistrez [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) et ajoutez-le à Extraire. Ce fichier de 484 octets est une image de cartouche synthétique, pas un jeu. Un émulateur ne peut pas le démarrer.

Extraire écrit `practice-cartridge.cci` de 1 048 576 octets. Son SHA-1 dans [Checksum](https://rom-weaver.com/file-checksum) est `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Vérifier le nom du fichier extrait

Utilisez le nom affiché dans **Fichiers**. Un `.zcia` produit `.cia`, un `.zcci` produit `.cci`, un `.zcxi` produit `.cxi` et un `.z3dsx` produit `.3dsx`.

Un fichier `.z3ds` peut produire `.cci` lorsque son contenu identifie une image de cartouche. Il ne produit pas toujours un nom `.3ds`.

Un `.zcci` est une image de cartouche `.cci` compressée avec Z3DS. Le décompresser redonne le `.cci`.

Consultez la [référence des noms Z3DS](../../reference/formats.md#z3ds-filename-variants) pour la correspondance complète. Renommer `.zcia` en `.z3ds` ne convertit pas le contenu CIA en image de cartouche. Pour cela, [convertissez le CIA en CCI](convert-cia-to-cci-browser.md).

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier n'est pas du Z3DS à l'intérieur, quel que soit son nom. Récupérez à nouveau le fichier compressé d'origine. |
| L'extraction s'arrête avec une erreur | Le fichier est incomplet ou endommagé. Comparez sa taille ou sa somme avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| L'émulateur refuse le fichier extrait | L'extraction ne déchiffre pas une ROM. Vérifiez si votre émulateur a besoin d'une copie déchiffrée. |

## Vérifier le résultat et l'espace

Ouvrez le fichier extrait dans un émulateur ou un outil compatible. L'extraction retire la compression ; elle ne déchiffre pas la ROM et ne change pas son format sous-jacent.

Si vous avez le fichier non compressé d'origine, comparez sa somme avec le téléchargement dans [Checksum](https://rom-weaver.com/file-checksum).

Assurez-vous que le navigateur et la destination de téléchargement ont assez d'espace libre pour le fichier non compressé. Gardez la copie compressée jusqu'à ce que vous vérifiiez le téléchargement.

Vous n'avez pas besoin d'extraire d'abord pour appliquer un patch : [patchez la ROM 3DS](../../how-to/patch-3ds-roms-browser.md) telle quelle.

Pour l'inverse, [compressez une ROM Nintendo 3DS en Z3DS](convert-to-z3ds-browser.md). Pour d'autres conteneurs, utilisez [Extraire des fichiers](../../how-to/extract-files-browser.md).
