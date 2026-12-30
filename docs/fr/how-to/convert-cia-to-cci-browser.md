# Convertir CIA en CCI : fichiers 3DS en ligne

Convertissez un `.cia` Nintendo 3DS déchiffré en image de cartouche `.cci` dans votre navigateur. Rien n'est envoyé ; les partitions sont copiées telles quelles.

<!-- START doctoc -->
## Table of contents

- [Convertir le CIA](#convertir-le-cia)
- [Essayer avec un paquet d'exemple](#essayer-avec-un-paquet-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Convertir le CIA

1. Ouvrez [Convertir](https://rom-weaver.com/convert-files).
2. Ajoutez un fichier `.cia`. Vous pouvez aussi le déposer ici ou utiliser **Choisir un fichier CIA** sur cette page.
3. Dans **Sortie**, gardez **CCI**. Modifiez le nom de fichier si vous le souhaitez.
4. Sélectionnez **Convertir et télécharger**.
5. Le fichier `.cci` se télécharge dès qu'il est prêt. S'il n'a pas été enregistré, sélectionnez le bouton **Télécharger**.

Pour stocker le `.cia` lui-même dans un fichier plus petit, choisissez plutôt **.zcia**. Cela ne crée pas d'image de cartouche.

Gardez la page ouverte jusqu'à la fin de la conversion et du téléchargement. Pour arrêter la conversion, utilisez le contrôle d'annulation de la barre de progression.

Renommer un `.cia` en `.cci` ne le convertit pas. Un `.cci` et une cartouche `.3ds` ont le même format. Vous pouvez renommer le résultat en `.3ds`.

Si votre fichier est un `.zcia`, [décompressez-le d'abord](extract-z3ds-browser.md). S'il se trouve dans une archive ZIP ou 7z, extrayez d'abord cette archive. Ajoutez ensuite le `.cia` lui-même.

## Essayer avec un paquet d'exemple

Enregistrez [practice-package.cia](../../samples/practice-discs/practice-package.cia) et ajoutez-le à Convertir. Ce fichier de 17 216 octets est synthétique, pas un jeu. Un émulateur ne peut pas le démarrer.

Convertir écrit `practice-package.cci` de 18 944 octets. Son SHA-1 dans [Checksum](https://rom-weaver.com/file-checksum) est `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| Le fichier **est chiffré** | rom-weaver ne possède pas les clés de console. Déchiffrez le CIA avec un outil qui utilise les clés de votre propre console, puis convertissez la copie déchiffrée. |
| Le fichier **est une mise à jour, un contenu téléchargeable ou un titre système** | Ils n'ont pas de forme de cartouche. Installez plutôt le CIA dans votre émulateur ou sur votre console. |
| Le fichier est **tronqué** | Le fichier est incomplet. Comparez sa taille avec la source, puis copiez-le ou téléchargez-le à nouveau. |

## Vérifier le résultat

Ouvrez le `.cci` dans votre émulateur. Gardez le `.cia` jusqu'à ce que vous l'ayez vérifié.

Si Convertir avertit que le contenu **ne correspond pas à son SHA-256**, le CIA est peut-être endommagé. Certains outils de déchiffrement conservent l'ancien hachage : un bon fichier peut donc aussi afficher cet avertissement.

Le nouvel en-tête de cartouche n'est pas signé. Deux paquets homebrew convertis démarrent dans Azahar 2127.1.1. La conversion n'a pas été testée sur console ni sur cartouche flash. Les jeux réels avec sauvegarde ne sont pas testés non plus.

Pour réduire le résultat, [compressez-le en ZCCI](convert-to-z3ds-browser.md). Pour convertir dans un terminal, utilisez le [guide CLI des archives](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci). La [référence des formats](../../reference/formats.md#cia-to-cci) liste ce que contient le nouvel en-tête.
