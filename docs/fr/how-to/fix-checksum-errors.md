# Corriger une erreur de somme de contrôle

Votre ROM n'est pas la version exacte attendue par le patch. Ce guide explique comment identifier la bonne ROM et résoudre l'erreur.

Par exemple, il s'agit parfois d'une v1.0 au lieu d'une v1.1 (comme Pokémon Rouge Feu), ou d'un fichier avec un en-tête de copieur supplémentaire (512 octets ajoutés par d'anciens lecteurs de cartouches). Ce guide aide à corriger `Source ROM checksum mismatch` (RomPatcher.js), `target window checksum mismatch` (xdelta) ou **Ce patch nécessite une autre ROM** dans rom-weaver.

Trouvez la cause, puis choisissez la bonne ROM. **Appliquer quand même** contourne la vérification ; cela ne répare pas la ROM.

<!-- START doctoc -->
## Table of contents

- [Que signifie l'avertissement ?](#que-signifie-lavertissement-)
- [Trouver la ROM attendue par le patch](#trouver-la-rom-attendue-par-le-patch)
- [Quels avertissements pouvez-vous ignorer ?](#quels-avertissements-pouvez-vous-ignorer-)
- [Vérifier ces causes dans l'ordre](#v%C3%A9rifier-ces-causes-dans-lordre)
- [Mauvaise région ou révision](#mauvaise-r%C3%A9gion-ou-r%C3%A9vision)
- [Mauvais fichier dans une archive](#mauvais-fichier-dans-une-archive)
- [Différences d'en-tête de cartouche](#diff%C3%A9rences-den-t%C3%AAte-de-cartouche)
- [Ordre des octets Nintendo 64](#ordre-des-octets-nintendo-64)
- [Mauvais ordre des patchs](#mauvais-ordre-des-patchs)
- [Fichiers déjà modifiés](#fichiers-d%C3%A9j%C3%A0-modifi%C3%A9s)

<!-- END doctoc -->

## Que signifie l'avertissement ?

Appliquer l'indique par **Ce patch nécessite une autre ROM** et nomme la ROM requise quand sa base de données la contient. D'autres patcheurs le formulent autrement : RomPatcher.js affiche `Source ROM checksum mismatch`, xdelta3 affiche `target window checksum mismatch`. Cela signifie généralement que le fichier de départ est mauvais.

Le contenu de votre ROM ne correspond pas à ce que le patch attend. Veillez à comparer le même type de somme de contrôle (comme CRC32, MD5 ou SHA-1) dans [Checksum de fichier](https://rom-weaver.com/file-checksum). Les patchs BPS et UPS embarquent des vérifications ; pour IPS, utilisez les notes de l'auteur. [Sommes de contrôle et noms de fichiers](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explique pourquoi.

## Trouver la ROM attendue par le patch

Un patch BPS ou UPS enregistre le CRC32 de la ROM dont il a été créé. Recherchez cette valeur pour connaître la version nécessaire.

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches) et ajoutez votre ROM et le patch.
2. Ouvrez **Infos du fichier** sur la carte ROM, ou **Entrée** sous **Infos du fichier** sur la carte du patch. Comparez le CRC32 **Attendue** avec le CRC32 **Calculée** de votre ROM.
3. Ouvrez une nouvelle [page Identifier](https://rom-weaver.com/identify-rom).
4. Collez le CRC32 attendu dans **Identify by checksum or game name**, puis sélectionnez la version.
5. Revenez à [Appliquer](https://rom-weaver.com/apply-rom-patches), touchez **Choisir une autre ROM** sur la carte du patch et choisissez votre propre copie de cette version. Elle remplace la mauvaise ROM.

Par exemple, Identifier nomme le CRC32 `DD88761C` comme `Pokemon - Fire Red Version (U) (V1.0) [!]` et `84EE4776` comme `Pokemon - Fire Red Version (U) (V1.1) [!]`. Un patch créé pour l'une échoue sur l'autre.

Pour IPS, xdelta et les autres formats, prenez la somme attendue dans les notes de l'auteur. [Rechercher des sommes de contrôle de ROM](../../how-to/search-rom-checksums-browser.md) traite de la recherche par CRC32, MD5 ou SHA-1.

<a id="quels-messages-sont-stricts-"></a>

## Quels avertissements pouvez-vous ignorer ?

Ouvrez **Infos du fichier** sur les cartes ROM et patch. Vous pouvez ignorer une différence de nom de fichier si la taille et les sommes de contrôle correspondent. Une différence de taille ou de somme signifie que le fichier lui-même est différent.

Appliquer s'arrête sur une différence tant que **Appliquer uniquement les ROM dont la somme correspond** est activé dans **Paramètres** (il est activé par défaut). Pour appliquer quand même une fois, sélectionnez **Appliquer quand même** sur la carte et confirmez. Activez **Toujours appliquer quand même, pour chaque patch. Vous pouvez le modifier dans les Paramètres.** dans cette fenêtre pour désactiver ce réglage.

## Vérifier ces causes dans l'ordre

1. Confirmez les notes de l'auteur : région, révision, nécessité éventuelle d'un en-tête de copieur, type de somme (CRC32, MD5 ou SHA-1), format du disque et ordre des patchs.
2. Partez d'une copie propre et non modifiée du jeu. Utilisez [Identifier](https://rom-weaver.com/identify-rom) si vous n'êtes pas sûr de votre version.
3. Comparez la somme de contrôle de la ROM ou de la piste de disque à l'intérieur d'un `.zip`, `.rvz` ou `.chd`, pas celle du fichier d'archive lui-même.
4. Vérifiez chaque cause ci-dessous dans l'ordre, en ne changeant qu'une chose à la fois.

## Mauvaise région ou révision

Utilisez la version documentée. Des noms de fichier ou des écrans titre similaires ne prouvent pas que les octets sont identiques entre régions ou révisions.

## Mauvais fichier dans une archive

Passez en **Detailed**, puis ouvrez **Fichiers** sur la carte ROM pour voir quel fichier de votre archive a été choisi. Pour choisir une autre ROM ou piste (pas simplement le plus gros `.bin`), retirez et ajoutez à nouveau l'archive puis sélectionnez la bonne entrée lorsqu'on vous le demande. Gardez les feuilles `.cue` ou `.gdi` avec tous leurs fichiers de pistes.

## Différences d'en-tête de cartouche

Un en-tête de copieur (512 octets supplémentaires ajoutés au début par d'anciens appareils de sauvegarde de cartouche) décale chaque position d'octet et modifie la somme de contrôle. Gardez le choix automatique dans **ROM header** sur la carte du patch, sauf indication contraire de l'auteur. Utilisez **Output Header** sous **Appliquer** → **Options** pour choisir si la ROM téléchargée garde ou retire cet en-tête. Le traitement de l'entrée et l'en-tête de sortie sont deux choix distincts.

## Ordre des octets Nintendo 64

Les fichiers `.z64`, `.v64` et `.n64` utilisent souvent différents ordres d'octets (des façons dont les lecteurs N64 arrangent les mêmes données de jeu). Le traitement automatique essaie l'ordre d'octets qui correspond à la somme de contrôle et rétablit l'ordre de votre fichier d'entrée lors de l'enregistrement. L'extension seule ne prouve pas l'ordre des octets.

## Mauvais ordre des patchs

Le premier patch peut réussir tandis que le suivant échoue. Vérifiez alors **S'applique à** et **Infos du fichier** sur chaque patch. Un patch dépendant doit suivre le résultat qu'il attend ; **Original ROM** lit la source propre. Rétablissez l'ordre et les interrupteurs requis par l'auteur. N'utilisez que des combinaisons optionnelles testées.

## Fichiers déjà modifiés

Revenez à une copie non modifiée du jeu, sauf si l'auteur indique de patcher par-dessus un patch précédent. Les fichiers déjà patchés, modifiés par un trainer, rognés (avec le remplissage vide supprimé) ou édités peuvent encore démarrer même si leurs octets diffèrent. Si nécessaire, créez une nouvelle copie (dump) de votre jeu.

Une fois les vérifications conformes, revenez à [Appliquer](https://rom-weaver.com/apply-rom-patches). Voir [pourquoi forcer malgré une différence est risqué](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) ou [la validation CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) pour d'autres diagnostics.
