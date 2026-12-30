# Corriger une erreur de somme de contrôle

Une erreur de somme de contrôle signifie que votre ROM n'est pas le fichier attendu : mauvaise région, révision, en-tête ou copie déjà modifiée.

Trouvez la cause, puis corrigez l'entrée. **Appliquer quand même** contourne la vérification ; cela ne répare pas la ROM.

<!-- START doctoc -->
## Table of contents

- [Que signifie l'avertissement ?](#que-signifie-lavertissement-)
- [Trouver la ROM attendue par le patch](#trouver-la-rom-attendue-par-le-patch)
- [Quels messages sont stricts ?](#quels-messages-sont-stricts-)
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

Les octets vérifiés diffèrent du fichier attendu. Comparez le même algorithme dans [Checksum](https://rom-weaver.com/file-checksum). BPS et UPS contiennent des vérifications ; pour IPS, utilisez les notes de l'auteur. [Sommes de contrôle et noms de fichiers](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explique les preuves.

## Trouver la ROM attendue par le patch

Un patch BPS ou UPS enregistre le CRC32 de la ROM dont il a été créé. Recherchez cette valeur pour connaître la version nécessaire.

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches) et ajoutez votre ROM et le patch.
2. Ouvrez **Vérifications** sur la carte ROM, ou **Entrée** sous **Vérifications** sur la carte du patch. Comparez le CRC32 **Attendu** avec le CRC32 **Calculé** de votre ROM.
3. Ouvrez une nouvelle [page Identifier](https://rom-weaver.com/identify-rom).
4. Collez le CRC32 attendu dans **Identifier par somme de contrôle ou nom de jeu**, puis sélectionnez la version.
5. Revenez à [Appliquer](https://rom-weaver.com/apply-rom-patches), touchez **Choisir une autre ROM** sur la carte du patch et choisissez votre propre copie de cette version. Elle remplace la mauvaise ROM.

Par exemple, Identifier nomme le CRC32 `DD88761C` comme `Pokemon - Fire Red Version (U) (V1.0) [!]` et `84EE4776` comme `Pokemon - Fire Red Version (U) (V1.1) [!]`. Un patch créé pour l'une échoue sur l'autre.

Pour IPS, xdelta et les autres formats, prenez la somme attendue dans les notes de l'auteur. [Rechercher des sommes de contrôle de ROM](../../how-to/search-rom-checksums-browser.md) traite de la recherche par CRC32, MD5 ou SHA-1.

## Quels messages sont stricts ?

Ouvrez **Vérifications** sur les cartes. Un nom de fichier différent est un simple avis si la taille et les sommes correspondent. Une taille ou une somme différente doit être examinée.

Appliquer s'arrête sur une différence tant que **Appliquer uniquement les ROM dont la somme correspond** est activé dans les Paramètres, ce qui est le cas par défaut. Pour appliquer quand même une fois, sélectionnez **Appliquer quand même** sur la carte et confirmez. **Toujours appliquer quand même, pour chaque patch** dans cette confirmation désactive l'option.

## Vérifier ces causes dans l'ordre

1. Confirmez la région, la révision, l'état de l'en-tête, l'algorithme de somme, la disposition du disque et l'ordre des patchs indiqués par l'auteur. Demandez les détails manquants.
2. Choisissez une ROM d'origine propre. Utilisez [Identifier](https://rom-weaver.com/identify-rom) pour une source inconnue.
3. Comparez les sommes des ROM ou pistes extraites, pas les hachages des conteneurs ZIP, RVZ ou CHD.
4. Vérifiez la cause correspondante ci-dessous ; changez une chose à la fois.

## Mauvaise région ou révision

Utilisez la version documentée. Des noms de fichier ou des écrans titre similaires ne prouvent pas que les octets sont identiques entre régions ou révisions.

## Mauvais fichier dans une archive

Passez en **Détaillé**, puis ouvrez **Fichiers** sur la carte ROM. Choisissez la ROM ou la piste attendue, pas simplement le plus gros BIN. Gardez les feuilles CUE/GDI et les pistes associées ensemble. Retirez l'archive et ajoutez-la à nouveau pour corriger une sélection.

## Différences d'en-tête de cartouche

Un en-tête de copieur, souvent 512 octets, modifie les décalages et les sommes. Gardez le traitement automatique sauf indication contraire. Vérifiez le contrôle d'en-tête sur la carte du patch, et **En-tête de sortie** sous **Appliquer** → **Options** pour le téléchargement. rom-weaver vérifie les formes avec et sans en-tête lorsque les indices du patch le permettent. Le traitement de l'entrée et l'en-tête de la sortie téléchargée sont deux choix distincts.

## Ordre des octets Nintendo 64

`.z64`, `.v64` et `.n64` utilisent souvent des ordres d'octets différents. Le traitement automatique essaie l'ordre prouvé par la somme de contrôle et rétablit l'ordre d'entrée en sortie. Les extensions seules ne sont pas une preuve.

## Mauvais ordre des patchs

Le premier patch peut réussir tandis que le suivant échoue. Vérifiez alors **S'applique à** et **Vérifications** sur chaque patch. Un patch dépendant doit suivre le résultat qu'il attend ; **ROM d'origine** lit la source propre. Rétablissez l'ordre et les interrupteurs requis par l'auteur. N'utilisez que des combinaisons optionnelles testées.

## Fichiers déjà modifiés

Revenez à la copie propre, sauf si la version exige explicitement une entrée incrémentale. Des fichiers patchés, entraînés, rognés ou modifiés peuvent encore démarrer tout en ayant de mauvais octets. Si nécessaire, répétez votre processus de dump légal.

Une fois les vérifications conformes, revenez à [Appliquer](https://rom-weaver.com/apply-rom-patches). Voir [pourquoi forcer malgré une différence est risqué](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) ou [la validation CLI](../../how-to/cli-apply.md#check-patches-without-writing-anything) pour d'autres diagnostics.
