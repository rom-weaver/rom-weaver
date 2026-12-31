# Décompresser Z3DS ou ZCCI en CCI en ligne

Décompressez les fichiers Nintendo 3DS compressés dans votre navigateur, ou [convertissez un `.cia` déchiffré en `.cci`](convert-cia-to-cci-browser.md). Vos fichiers restent locaux.

Les formats `.z3ds`, `.zcci`, `.zcxi`, `.zcia` et `.z3dsx` redeviennent des fichiers 3DS ordinaires non compressés sur votre appareil. Astuce : pour les jeux sur cartouche, `.3ds` et `.cci` sont le même format, vous pouvez donc renommer l'un en l'autre.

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
2. Ajoutez un fichier `.z3ds`, `.zcci`, `.zcxi`, `.zcia` ou `.z3dsx` dans **Archive**. Vous pouvez aussi utiliser **Choisir un fichier Z3DS** sur cette page, ou le déposer ici pour ouvrir Extraire avec ce fichier.
3. Attendez que le fichier non compressé apparaisse dans **Fichiers**.
4. Gardez ce fichier coché, puis sélectionnez **Télécharger 1 fichier**.
5. Enregistrez le téléchargement avant d'ajouter un autre fichier compressé.

Gardez la page ouverte jusqu'à la fin de l'extraction et du téléchargement. Pour arrêter l'extraction, sélectionnez le bouton d'annulation (**×**) sur la barre de progression.

Si votre fichier compressé se trouve dans une archive `.zip` ou `.7z`, vous pouvez ajouter cette archive à la place. Extraire ouvre aussi les fichiers compressés pris en charge qui s'y trouvent.

## Essayer avec une cartouche d'exemple

Enregistrez [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) et ajoutez-le à Extraire. Ce fichier de 484 octets est une petite image de cartouche de test, pas un vrai jeu : un émulateur ne peut donc pas le démarrer.

Extraire écrit `practice-cartridge.cci` de 1 048 576 octets. Sa somme de contrôle SHA-1 (empreinte numérique) dans [Checksum de fichier](https://rom-weaver.com/file-checksum) est `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Vérifier le nom du fichier extrait

Utilisez le nom affiché dans **Fichiers**. Un `.zcia` produit `.cia`, un `.zcci` produit `.cci`, un `.zcxi` produit `.cxi` et un `.z3dsx` produit `.3dsx`.

Un fichier `.z3ds` produit `.cci` lorsque son contenu est une image de cartouche, plutôt que de toujours se terminer par `.3ds`. Un `.zcci` est une image de cartouche `.cci` compressée, donc le décompresser redonne `.cci`.

Consultez la [référence des noms Z3DS](../../reference/formats.md#z3ds-filename-variants) pour la liste complète. Renommer `.zcia` en `.z3ds` ne transforme pas un paquet CIA en image de cartouche ; pour cela, [convertissez le CIA en CCI](convert-cia-to-cci-browser.md).

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier ne contient pas de données Z3DS à l'intérieur, quel que soit son nom. Récupérez à nouveau le fichier compressé d'origine. |
| L'extraction s'arrête avec une erreur | Le fichier est incomplet ou endommagé. Comparez sa taille ou sa somme avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| L'émulateur refuse le fichier extrait | La décompression retire uniquement la compression Z3DS. Si le jeu a été dumpé chiffré depuis une 3DS sans être déchiffré d'abord, la plupart des émulateurs ne le lanceront toujours pas. |

## Vérifier le résultat et l'espace

Ouvrez le fichier extrait dans un émulateur ou un outil compatible. La décompression retire uniquement la compression Z3DS ; elle ne déchiffre pas une ROM chiffrée et ne change pas son format de jeu.

Si vous avez la somme de contrôle du fichier non compressé d'origine, vérifiez votre téléchargement dans [Checksum de fichier](https://rom-weaver.com/file-checksum) et collez la valeur attendue dans **Compare with an expected checksum**.

Assurez-vous que votre navigateur et votre dossier de téléchargement ont assez d'espace libre pour le fichier non compressé. Gardez la copie compressée jusqu'à ce que vous vérifiiez le téléchargement.

Vous n'avez pas besoin de décompresser un fichier avant de le patcher : [patchez la ROM 3DS](../../how-to/patch-3ds-roms-browser.md) telle quelle.

Pour l'inverse, [compressez une ROM Nintendo 3DS en Z3DS](convert-to-z3ds-browser.md). Pour d'autres conteneurs, utilisez [Extraire des fichiers](../../how-to/extract-files-browser.md).
