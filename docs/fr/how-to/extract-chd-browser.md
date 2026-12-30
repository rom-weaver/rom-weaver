# Convertir CHD en ISO, BIN/CUE ou GDI en ligne

Décompressez un CHD localement dans votre navigateur avec ce convertisseur CHD vers ISO, sans envoyer le disque. Il produit aussi du BIN/CUE et du GDI.

Les DVD donnent une ISO. Les CD et GD-ROM Dreamcast donnent du BIN/CUE.

<!-- START doctoc -->
## Table of contents

- [Extraire le disque](#extraire-le-disque)
- [Télécharger les fichiers du disque](#t%C3%A9l%C3%A9charger-les-fichiers-du-disque)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat et l'espace](#v%C3%A9rifier-le-r%C3%A9sultat-et-lespace)

<!-- END doctoc -->

## Extraire le disque

1. Ouvrez [Extraire](https://rom-weaver.com/extract-files).
2. Ajoutez un fichier `.chd` dans **Archive**, choisissez-le avec **Choisir un fichier CHD ou RVZ** sur cette page, ou déposez-le ici pour ouvrir Extraire avec ce fichier.
3. Attendez que les fichiers extraits apparaissent dans **Fichiers**. Un CD ou GD-ROM ressort en un BIN et un CUE.
4. Pour un BIN par piste, ouvrez **Options** dans **Fichiers**. Activez **Séparer le BIN par piste**. Un GD-ROM ressort alors en GDI avec ses fichiers de pistes.

Extraire accepte une archive ou une image de disque. Annulez depuis la barre de progression ; sélectionnez **Extraire à nouveau** pour recommencer.

## Télécharger les fichiers du disque

1. Pour un DVD, sélectionnez l'ISO et choisissez **Télécharger 1 fichier**.
2. Pour un CD ou GD-ROM, sélectionnez la feuille et toutes ses pistes.
3. Choisissez **Télécharger N fichiers en ZIP** pour plusieurs fichiers.
4. Quand le ZIP est écrit, le navigateur l'enregistre. Sinon, sélectionnez **Télécharger `<nom>.zip`**.
5. Décompressez le ZIP avant d'ouvrir le disque dans votre émulateur.

Gardez la feuille CUE ou GDI et les pistes ensemble avec leurs noms d'origine. Utilisez la sortie dans **Fichiers**. Tous les CHD ne se convertissent pas en ISO ; renommer BIN en ISO ne convertit pas ses secteurs.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **n'est pas une archive ou une image de disque qu'Extraire peut ouvrir** | Le fichier n'est pas un CHD à l'intérieur, quel que soit son nom. Récupérez à nouveau le `.chd` d'origine. |
| Le CHD ne s'ouvre pas | Le fichier est généralement incomplet. Comparez sa taille ou sa somme avec la source, puis copiez-le ou téléchargez-le à nouveau. |
| Vous attendiez une ISO mais obtenez BIN/CUE | Le CHD contient un CD, pas un DVD. Ouvrez le `.cue` dans votre émulateur. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-a-chd). |

## Vérifier le résultat et l'espace

Prévoyez de l'espace pour le disque non compressé, l'espace de travail du navigateur et le téléchargement. Les quotas et la mémoire varient selon l'appareil. Gardez cette page ouverte jusqu'à la fin du téléchargement ; en cas d'échecs mémoire/espace répétés, utilisez [l'extraction native](../../how-to/work-with-archives.md#extract-a-chd).

Le [tutoriel du disque synthétique](../../tutorials/patch-compressed-disc.md) fournit un exemple sûr. Après ses deux patchs, le BIN fusionné (**Séparer le BIN par piste** désactivé) fait 32 768 octets, avec le SHA-1 `ebce631d802abe7c450e3f6cb658f9679701fdd6`. Vérifiez le BIN extrait avec [Checksum](https://rom-weaver.com/file-checksum), pas le CHD ni le CUE. Ce petit exemple ne teste pas les disques de plusieurs gigaoctets.

Pour votre disque, vérifiez que toutes les pistes sont présentes et testez l'émulateur avant de supprimer le CHD. Qu'un CD donne du BIN/CUE plutôt qu'une ISO est attendu.

Vous n'avez pas besoin d'extraire un disque PS2 pour appliquer un patch : [patchez le jeu PS2](../../how-to/patch-ps2-games-browser.md) directement en CHD.

Pour compresser à nouveau le disque, utilisez le [convertisseur CHD](convert-to-chd-browser.md) ou suivez [Convertir BIN/CUE en CHD](convert-to-chd-browser.md#convertir-un-disque-bincue-en-chd). Pour d'autres entrées, suivez [Extraire des fichiers](../../how-to/extract-files-browser.md).
