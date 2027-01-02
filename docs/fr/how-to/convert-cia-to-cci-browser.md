# Convertir CIA en CCI : fichiers 3DS en ligne

Convertissez un `.cia` Nintendo 3DS déchiffré en image de cartouche `.cci` pour les émulateurs. Les fichiers restent sur votre appareil.

Un `.cia` est un paquet 3DS installable, tandis qu'une image `.cci` se lance directement dans les émulateurs. ROM Weaver convertit uniquement `.cia` vers `.cci`, pas `.cci` vers `.cia`.

<!-- START doctoc -->
## Table of contents

- [Convertir le CIA](#convertir-le-cia)
- [Essayer avec un paquet d'exemple](#essayer-avec-un-paquet-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Convertir le CIA

1. Ouvrez [Convertir](https://rom-weaver.com/convert-files).
2. Ajoutez un fichier `.cia` dans **Entrées** (sous **ROM et fichiers**). Vous pouvez aussi le déposer ici ou utiliser **Choisir un fichier CIA** sur cette page.
3. Dans **Sortie**, gardez **CCI**. Modifiez le nom de fichier si vous le souhaitez (sans l'extension).
4. Sélectionnez **Convertir et télécharger** (ou **Convertir** sur certains navigateurs mobiles).
5. Le fichier `.cci` se télécharge dès qu'il est prêt. S'il ne s'est pas enregistré automatiquement, sélectionnez le bouton **Download again** (ou **Télécharger**) affiché avec le nom de fichier.

Les données du jeu dans le paquet sont copiées sans modification. Pour réduire le `.cia` lui-même sans le transformer en image de cartouche, choisissez plutôt **.zcia** dans **Sortie**.

Gardez la page ouverte jusqu'à la fin de la conversion et du téléchargement. Pour arrêter la conversion, sélectionnez le bouton d'annulation (**×**) sur la barre de progression.

Renommer un `.cia` en `.cci` ne le convertit pas. Un `.cci` et une cartouche `.3ds` ont le même format : vous pouvez donc renommer le résultat `.cci` en `.3ds` si votre émulateur attend du `.3ds`.

Si votre fichier est un `.zcia`, [décompressez-le d'abord](extract-z3ds-browser.md). S'il se trouve dans une archive `.zip` ou `.7z`, extrayez d'abord cette archive, puis ajoutez le `.cia` lui-même.

## Essayer avec un paquet d'exemple

Enregistrez [practice-package.cia](../../samples/practice-discs/practice-package.cia) et ajoutez-le à Convertir. Ce fichier de 17 216 octets est un petit fichier de test, pas un vrai jeu : un émulateur ne peut donc pas le démarrer.

Convertir écrit `practice-package.cci` de 18 944 octets. Sa somme de contrôle SHA-1 (empreinte numérique) dans [Checksum de fichier](https://rom-weaver.com/file-checksum) est `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| Le fichier **est chiffré** | ROM Weaver ne possède pas les clés de console. Déchiffrez d'abord le `.cia` avec un outil utilisant les clés de votre propre console 3DS, puis convertissez la copie déchiffrée. |
| Le fichier **est une mise à jour, un contenu téléchargeable ou un titre système** | Seuls les jeux, démos et homebrew peuvent devenir des images de cartouche. Installez les mises à jour, DLC ou titres système dans votre émulateur ou sur votre console à la place. |
| Le fichier est **tronqué** | Le fichier est incomplet. Comparez sa taille avec la source, puis copiez-le ou téléchargez-le à nouveau. |

## Vérifier le résultat

Ouvrez le `.cci` dans votre émulateur. Gardez le `.cia` d'origine jusqu'à ce que vous ayez vérifié le résultat.

Si Convertir avertit que le contenu **ne correspond pas à son SHA-256**, le `.cia` est peut-être endommagé. Certains outils de déchiffrement conservent l'ancien hachage : un fichier qui fonctionne peut donc aussi afficher cet avertissement.

Le nouvel en-tête de cartouche n'a pas de signature Nintendo (il n'est pas signé) : les émulateurs peuvent donc le lancer, tandis que les vraies consoles ou les cartouches flash peuvent le refuser. Deux paquets homebrew convertis démarrent dans Azahar 2127.1.1. Les vraies consoles, cartouches flash et jeux commerciaux avec données de sauvegarde n'ont pas été testés.

Pour réduire le résultat, [compressez-le en ZCCI](convert-to-z3ds-browser.md). Pour convertir dans un terminal, utilisez le [guide CLI des archives](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci). La [référence des formats](../../reference/formats.md#cia-to-cci) liste ce que contient le nouvel en-tête.
