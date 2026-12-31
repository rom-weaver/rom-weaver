# Appliquer un patch xdelta sur ROM ou disque

Appliquez un patch xdelta à une ROM ou une image de disque avec la page [Appliquer](https://rom-weaver.com/apply-rom-patches). Les fichiers restent sur votre appareil.

Vous n'avez pas besoin d'installer xdelta.

<!-- START doctoc -->
## Table of contents

- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Appliquer le patch xdelta](#appliquer-le-patch-xdelta)
- [Vérifier le fichier source](#v%C3%A9rifier-le-fichier-source)
- [Essayer avec les fichiers d'exemple](#essayer-avec-les-fichiers-dexemple)
- [Patcher une image de disque](#patcher-une-image-de-disque)
- [Voir aussi](#voir-aussi)

<!-- END doctoc -->

## Ce qu'il vous faut

- Le patch : un fichier `.xdelta`, `.delta`, `.dat` ou `.vcdiff`. Il ne contient que les modifications, pas le jeu.
- Votre propre copie de la ROM, de l'image de disque ou de la piste exacte indiquée par l'auteur.
- Les notes de l'auteur : région, révision, format de disque attendu (comme `.iso` ou `.bin`/`.cue`) et somme de contrôle (empreinte numérique du fichier) lorsqu'il en fournit une.

## Appliquer le patch xdelta

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Déposez la ROM ou l'image de disque et le patch dans **Entrées**, ou choisissez **Ajouter des fichiers**.
3. Attendez la fin de **Calcul des sommes de contrôle**. Si on vous le demande, choisissez l'entrée nommée par l'auteur.
4. [Vérifiez le fichier source](#vérifier-le-fichier-source). La ligne **Infos du fichier** de la carte du patch affiche une coche ou **Prêt, non vérifié**. En vue **Simple**, elle affiche aussi **XDELTA** ou **VCDIFF**.
5. Choisissez **Appliquer et télécharger** et enregistrez le résultat.

Le téléchargement porte le nom du fichier source et du patch, par exemple `game [hack].bin`. Votre fichier d'origine reste inchangé.

## Vérifier le fichier source

Certains patchs xdelta enregistrent une empreinte intégrée du fichier (appelée armor) ou des vérifications par bloc (appelées sommes de fenêtre) pour détecter un mauvais fichier source. D'autres s'appliquent sans vérifier. Ce qu'Appliquer détecte dépend de la façon dont l'auteur a créé le patch.

- Un patch créé avec armor enregistre une somme de contrôle BLAKE3 du fichier source. Une mauvaise source échoue avec un message `input checksum mismatch for blake3...`, et **Appliquer et télécharger** est bloqué.
- Un patch avec sommes de fenêtre vérifie chaque bloc pendant l'exécution. Une mauvaise source affiche **Ce patch nécessite une autre ROM** avec un message `output checksum mismatch for adler32 at offset ...`, et **Appliquer et télécharger** est bloqué.
- Un patch sans l'un ni l'autre s'applique à une mauvaise source sans avertissement.

Pour les patchs sans armor, **Prêt, non vérifié** signifie que le patch s'applique sans vérifier la source au préalable. Ajoutez la somme de l'auteur comme vérification d'entrée sur la carte du patch, comme dans [Vérifier la ROM vous-même](apply-ips-patch-browser.md#vérifier-la-rom-vous-même). Un mauvais fichier échoue alors à la vérification.

Après une vérification échouée, [Corriger une erreur de somme de contrôle](fix-checksum-errors.md) liste les causes. Un nouveau fichier déposé dans **Entrées** remplace le mauvais.

## Essayer avec les fichiers d'exemple

1. Enregistrez [hello-world.nes](https://rom-weaver.com/hello-world.nes), une petite ROM homebrew, et [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), un patch de 88 octets.
2. Ajoutez les deux à [Appliquer](https://rom-weaver.com/apply-rom-patches).
3. Ouvrez **Infos du fichier** sur la carte du patch. À côté de **Input: Original ROM (detected)** (ou **Input: Automatic detection**), ouvrez **Add**, choisissez **CRC32**, et collez `3e30b9b3`. Cela permet à Appliquer de vérifier la ROM source pour vous.
4. Choisissez **Appliquer et télécharger**.

Le message du jeu passe de `HELLO WORLD` à `ROM WORLD`. La ROM modifiée fait toujours 24 592 octets. Pour la vérifier dans [Checksum de fichier](https://rom-weaver.com/file-checksum), collez `888a122bc19f2146fb459420f99166b3649a7029` dans **Compare with an expected checksum**.

## Patcher une image de disque

Pour les fichiers et formats de sortie d'une console, voir [patcher GameCube ou Wii](../../how-to/patch-gamecube-wii-games-browser.md) ou [patcher PS2](../../how-to/patch-ps2-games-browser.md). Pour une image de cartouche 3DS, voir [patcher une ROM 3DS](../../how-to/patch-3ds-roms-browser.md).

Un patch de disque attend un format de disque exact. Ajoutez les fichiers nommés par l'auteur :

- un `.iso` seul ;
- un disque BIN/CUE avec son `.cue` et chaque piste `.bin` ;
- un CHD, RVZ, ZIP ou 7z tel quel, car Appliquer l'extrait d'abord.

Une extension `.bin` ou `.iso` seule ne garantit pas le bon format de disque. Comparez la somme de l'auteur avec l'image de disque ou la piste à l'intérieur, pas avec l'archive qui l'entoure.

La sortie d'une image de disque commence par un format de disque compressé, comme **.chd**. [Choisir la sortie et appliquer](apply-rom-patches.md) explique comment garder des fichiers bruts. Les grands disques demandent de la mémoire et de l'espace libres ; [limites du navigateur](../../explanation/local-first.md#what-this-costs-you) donne les détails.

## Voir aussi

- [Patcher un disque CHD compressé](../../tutorials/patch-compressed-disc.md) : entraînez-vous sur un disque fourni.
- [Appliquer plusieurs patchs dans l'ordre](apply-rom-patches.md) : les versions qui fournissent plusieurs patchs.
- [Créer un patch ROM](../../how-to/create-rom-patches.md) : publiez votre propre xdelta.
- [xdelta et autres formats comparés](../../explanation/patch-formats.md#xdelta-and-vcdiff) : ce qu'enregistre xdelta.
- [Appliquer des patchs avec la CLI](../../how-to/cli-apply.md) : le même travail depuis un terminal.
- Autres formats : [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md) et [UPS](../../how-to/apply-ups-patch-browser.md). Pour le reste, voir [comment patcher une ROM](apply-rom-patches.md).
