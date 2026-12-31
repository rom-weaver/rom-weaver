# Convertir CHD en ISO, BIN/CUE ou GDI en ligne

Décompressez une image de disque CHD en ISO, BIN/CUE ou GDI dans votre navigateur. Votre disque reste sur votre appareil, sans envoi ni compte.

Les DVD se décompressent en ISO. Les CD se décompressent en BIN/CUE. Les GD-ROM Dreamcast se décompressent en BIN/CUE par défaut, ou en GDI lorsque **Séparer le BIN par piste** est activé.

<!-- START doctoc -->
## Table of contents

- [Extraire le disque](#extraire-le-disque)
- [Télécharger les fichiers du disque](#t%C3%A9l%C3%A9charger-les-fichiers-du-disque)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat et l'espace](#v%C3%A9rifier-le-r%C3%A9sultat-et-lespace)

<!-- END doctoc -->

## Extraire le disque

Pour commencer directement ici, sélectionnez **Choisir un fichier CHD ou RVZ** sur cette page, ou déposez votre fichier `.chd` sur la page.

1. Ou ouvrez [Extraire](https://rom-weaver.com/extract-files) et ajoutez un fichier `.chd` dans **Archive**.
2. Attendez que les fichiers décompressés apparaissent dans **Fichiers**. Par défaut, un CD ou GD-ROM ressort en un fichier `.bin` et un fichier `.cue`.
3. Pour les CD multipistes ou les GD-ROM Dreamcast, **Options** apparaît dans **Fichiers** avec **Séparer le BIN par piste**. Laissez-le désactivé pour la plupart des émulateurs CD, ou activez-le si votre outil ou émulateur Dreamcast a besoin d'un `.bin` par piste (ou de pistes `.gdi`).

Extraire traite une image de disque à la fois. Vous pouvez annuler depuis la barre de progression, et sélectionner **Extraire à nouveau** pour relancer avec une autre disposition de pistes.

## Télécharger les fichiers du disque

Tous les fichiers décompressés sont sélectionnés par défaut.

1. Pour un DVD (un fichier `.iso`), sélectionnez **Télécharger 1 fichier**.
2. Pour un CD ou un GD-ROM, gardez la feuille `.cue` ou `.gdi` et tous ses fichiers de pistes sélectionnés, puis sélectionnez le bouton de téléchargement ZIP (tel que **Télécharger 2 fichiers en ZIP**).
3. Quand le ZIP est prêt, le navigateur l'enregistre. S'il ne l'a pas enregistré, sélectionnez **Télécharger `<nom>.zip`**.
4. Décompressez le fichier téléchargé avant d'ouvrir le disque.
5. Ouvrez le fichier `.iso`, `.cue` ou `.gdi` dans votre émulateur (pas un fichier de piste `.bin`).

Gardez la feuille `.cue` ou `.gdi` et ses fichiers de pistes dans le même dossier avec leurs noms d'origine. Tous les CHD ne peuvent pas devenir une ISO, et renommer un fichier `.bin` en `.iso` ne fonctionnera pas.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier n'est pas un CHD valide à l'intérieur, quel que soit son nom de fichier. Téléchargez ou copiez à nouveau le `.chd` d'origine. |
| Le CHD ne s'ouvre pas | Le fichier est généralement incomplet. Comparez sa taille ou sa somme de contrôle (empreinte numérique) avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| Vous attendiez une ISO mais obtenez BIN/CUE | Le CHD contient un jeu CD, pas un DVD. Ouvrez le fichier `.cue` dans votre émulateur. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-a-chd). |

## Vérifier le résultat et l'espace

Laissez assez d'espace libre sur votre appareil pour le disque décompressé, l'espace de travail du navigateur et le téléchargement enregistré. Les limites de stockage et la mémoire du navigateur varient selon l'appareil ; gardez cet onglet ouvert jusqu'à la fin du téléchargement. En cas d'erreurs répétées de mémoire ou de stockage, utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-a-chd).

Avant de supprimer votre `.chd`, vérifiez que toutes les pistes sont présentes et testez le disque décompressé dans votre émulateur. Pour essayer d'abord un petit CHD d'exercice, suivez le [tutoriel du disque synthétique](../../tutorials/patch-compressed-disc.md).

Vous n'avez pas besoin de décompresser un CHD PS2 uniquement pour appliquer un patch : [patchez le jeu PS2](../../how-to/patch-ps2-games-browser.md) directement en CHD.

Pour compresser à nouveau le disque, utilisez le [convertisseur CHD](convert-to-chd-browser.md) ou suivez [Convertir BIN/CUE en CHD](convert-to-chd-browser.md#convertir-un-disque-bincue-en-chd). Pour d'autres archives, suivez [Extraire des fichiers](../../how-to/extract-files-browser.md).
