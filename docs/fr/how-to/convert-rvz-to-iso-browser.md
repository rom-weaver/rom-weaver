# Convertir RVZ en ISO en ligne

Extrayez une image de disque GameCube ou Wii RVZ en ISO localement dans votre navigateur. Utilisez ce convertisseur RVZ vers ISO sans envoyer votre disque.

<!-- START doctoc -->
## Table of contents

- [Extraire l'ISO](#extraire-liso)
- [Essayer avec un disque d'exemple](#essayer-avec-un-disque-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier la compatibilité et l'espace](#v%C3%A9rifier-la-compatibilit%C3%A9-et-lespace)

<!-- END doctoc -->

## Extraire l'ISO

1. Ouvrez [Extraire](https://rom-weaver.com/extract-files).
2. Ajoutez un fichier `.rvz` dans **Archive**, ou choisissez-le avec **Choisir un fichier CHD ou RVZ** sur cette page, ou déposez-le ici pour ouvrir Extraire avec ce fichier.
3. Attendez que **Fichiers** affiche `game.iso`, avec le nom de votre RVZ comme base.
4. Gardez l'ISO sélectionnée.
5. Choisissez **Télécharger 1 fichier**.
6. Enregistrez le fichier `.iso`.

Extraire accepte une archive ou une image de disque à la fois. N'ajoutez un autre fichier qu'après la fin du téléchargement.

## Essayer avec un disque d'exemple

Enregistrez [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) et ajoutez-le à Extraire. Ce fichier de 2 728 octets est une image GameCube synthétique, pas un jeu. Un émulateur ne peut pas le démarrer.

Extraire écrit `practice-disc.iso` de 1 048 576 octets. Son SHA-1 dans [Checksum](https://rom-weaver.com/file-checksum) est `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier n'est pas un RVZ à l'intérieur, quel que soit son nom. Récupérez à nouveau le `.rvz` d'origine. |
| L'extraction s'arrête avec une erreur | Le RVZ est incomplet ou endommagé. Comparez sa taille ou sa somme avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-an-iso-from-rvz). |

## Vérifier la compatibilité et l'espace

RVZ stocke efficacement les données de disque GameCube et Wii. ISO est compatible avec plus d'outils mais demande généralement plus d'espace.

Prévoyez l'ISO non compressée, l'espace de travail du navigateur et le téléchargement enregistré, pas seulement la taille du RVZ. La mémoire de l'appareil, le quota du navigateur et l'espace disque varient ; aucune taille maximale universelle n'est garantie. Gardez l'onglet ouvert jusqu'à la fin du téléchargement.

Par exemple, `mon-disque.rvz` donne `mon-disque.iso`. Si vous avez conservé l'ISO d'origine, comparez sa somme avec l'ISO extraite dans [Checksum](https://rom-weaver.com/file-checksum), pas avec le hachage du RVZ. Gardez le RVZ jusqu'à ce que vous testiez l'ISO. En cas d'échecs mémoire/espace répétés, utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-an-iso-from-rvz).

Pour d'autres entrées, utilisez [Extraire des fichiers](../../how-to/extract-files-browser.md). [Choisir un format de compression](../../explanation/compression-formats.md) compare RVZ aux autres conteneurs.

Vous n'avez pas besoin de l'ISO pour appliquer un patch : [patchez le disque GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) directement en RVZ.

Pour compresser à nouveau l'ISO, suivez [Convertir ISO en RVZ](convert-to-rvz-browser.md).
