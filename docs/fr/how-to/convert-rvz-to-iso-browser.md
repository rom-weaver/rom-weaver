# Convertir RVZ en ISO en ligne

Décompressez une image de disque GameCube ou Wii RVZ en ISO localement dans votre navigateur. Votre jeu reste sur votre appareil.

Aucune installation de Dolphin n'est nécessaire.

<!-- START doctoc -->
## Table of contents

- [Extraire l'ISO](#extraire-liso)
- [Essayer avec un disque d'exemple](#essayer-avec-un-disque-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier la compatibilité et l'espace](#v%C3%A9rifier-la-compatibilit%C3%A9-et-lespace)

<!-- END doctoc -->

## Extraire l'ISO

Pour commencer directement ici, sélectionnez **Choisir un fichier CHD ou RVZ** sur cette page, ou déposez votre fichier `.rvz` sur la page.

1. Ou ouvrez [Extraire](https://rom-weaver.com/extract-files) et ajoutez un fichier `.rvz` dans **Archive**.
2. Attendez que **Fichiers** affiche votre fichier `.iso`, en conservant le nom de votre RVZ (en remplaçant `.rvz` par `.iso`).
3. Gardez l'ISO cochée.
4. Sélectionnez **Télécharger 1 fichier** et enregistrez le `.iso`.

Extraire traite une image de disque à la fois. Attendez la fin du téléchargement avant d'ajouter un autre fichier.

## Essayer avec un disque d'exemple

Téléchargez [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) et ajoutez-le à Extraire. Ce fichier de 2 728 octets est un petit fichier de test GameCube, pas un jeu jouable : un émulateur ne peut donc pas le démarrer.

Extraire écrit `practice-disc.iso` (`1 048 576` octets). Sa somme de contrôle SHA-1 (empreinte numérique) dans [Checksum de fichier](https://rom-weaver.com/file-checksum) est `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier n'est pas un RVZ à l'intérieur, quel que soit son nom de fichier. Téléchargez ou copiez à nouveau le `.rvz` d'origine. |
| L'extraction s'arrête avec une erreur | Le RVZ est incomplet ou endommagé. Comparez sa taille ou sa somme avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-an-iso-from-rvz). |

## Vérifier la compatibilité et l'espace

RVZ économise de l'espace de stockage pour les disques GameCube et Wii. Un fichier ISO simple prend plus de place, environ 1,4 Go pour un disque GameCube ou 4,4 Go pour un disque Wii standard, mais fonctionne avec plus d'outils.

Prévoyez beaucoup d'espace libre pour l'ISO décompressée, l'espace de travail du navigateur et le téléchargement enregistré. La mémoire disponible et les limites de stockage du navigateur varient selon l'appareil : gardez donc cet onglet ouvert jusqu'à la fin du téléchargement. En cas d'erreurs répétées de mémoire ou d'espace, utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-an-iso-from-rvz).

Par exemple, `mon-disque.rvz` se décompresse en `mon-disque.iso`. Si vous avez conservé l'ISO d'origine, comparez sa somme de contrôle dans [Checksum de fichier](https://rom-weaver.com/file-checksum) avec le `.iso` décompressé, pas avec la somme du `.rvz`. Gardez le RVZ jusqu'à ce que vous testiez l'ISO.

Pour d'autres formats, utilisez [Extraire des fichiers](../../how-to/extract-files-browser.md). [Choisir un format de compression](../../explanation/compression-formats.md) compare RVZ aux autres formats.

Vous n'avez pas besoin d'une ISO uniquement pour appliquer un patch : [patchez le disque GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) directement en RVZ.

Pour compresser à nouveau l'ISO, suivez [Convertir ISO en RVZ](convert-to-rvz-browser.md).
