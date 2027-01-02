# Patcher une ROM : BPS, IPS, UPS ou xdelta

Ajoutez un patch à une ROM en quatre étapes avec le [patcheur ROM en ligne](https://rom-weaver.com/apply-rom-patches) gratuit. Essayez les fichiers d'exemple si besoin. Aucun envoi.

<!-- START doctoc -->
## Table of contents

- [Patcher une ROM en quatre étapes](#patcher-une-rom-en-quatre-%C3%A9tapes)
- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Ce que vérifie chaque format](#ce-que-v%C3%A9rifie-chaque-format)
- [Appliquer plusieurs patchs dans l'ordre](#appliquer-plusieurs-patchs-dans-lordre)
- [Choisir la sortie](#choisir-la-sortie)
- [Si la ROM ne correspond pas](#si-la-rom-ne-correspond-pas)
- [Tester le résultat](#tester-le-r%C3%A9sultat)

<!-- END doctoc -->

## Patcher une ROM en quatre étapes

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches) et déposez les deux fichiers dans **Entrées**, ou choisissez **Ajouter des fichiers**. Un dossier, une archive ZIP, 7z ou RAR fonctionne aussi. Si on vous le demande, choisissez le fichier indiqué par l'auteur.
2. Attendez la fin de **Calcul des sommes de contrôle**, puis lisez **Propriétés** sur la carte du patch :
   - Une coche : sélectionnez la coche pour voir ce qui correspond. Si elle indique « The input matches what this patch produces », le patch annulera la modification ; pour patcher le jeu, partez de la ROM propre.
   - **Prêt, non vérifié** : ce patch ne peut pas vérifier la ROM lui-même. [Comparez la somme de contrôle de l'auteur](../../how-to/checksum-roms-browser.md) vous-même.
   - **Ce patch nécessite une autre ROM** : [corrigez l'erreur](fix-checksum-errors.md) d'abord.
3. Choisissez **Appliquer et télécharger** et enregistrez le nouveau fichier. Votre ROM d'origine reste inchangée.
4. Si **Jouer** est disponible, choisissez-le pour [tester le résultat](test-roms-in-browser.md).

Gardez votre copie propre : vous en aurez besoin pour la prochaine version du patch. Un fichier `.bps`, `.ips` ou `.ups` est un patch, pas un jeu ; l'émulateur n'ouvre que la ROM produite par l'application.

Pas encore de fichiers ? Ouvrez l'[exercice guidé](https://rom-weaver.com/apply-rom-patches?guide=apply) et appuyez sur **Utiliser les fichiers d'exercice** pour charger une ROM homebrew et deux patchs.

## Ce qu'il vous faut

- **ROM d'origine :** votre propre copie du jeu dans la version exacte indiquée par l'auteur du patch, avec la même région et la même révision.
- **Patch :** le fichier `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` ou un autre [format pris en charge](../../reference/formats.md#patch-formats). Vous pouvez le laisser zippé.

Si le jeu est sur GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, NES, Nintendo DS ou PlayStation 1, lisez le guide de votre console : [GameCube et Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [NES](../../how-to/patch-nes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) ou [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Un dump 3DS chiffré et un dump déchiffré sont deux fichiers différents : un patch pour l'un ne fonctionne pas sur l'autre.

Lisez les notes de l'auteur avant de commencer. Recherchez la somme de contrôle (l'empreinte numérique d'un fichier), si la ROM doit avoir un en-tête (512 octets supplémentaires sur certains dumps de cartouche), et l'ordre s'il y a plusieurs patchs. Comparez la somme de contrôle, pas le nom de fichier. [Comment fonctionne le patchage](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explique pourquoi.

## Ce que vérifie chaque format

| Format | Vérification de la ROM d'origine |
| --- | --- |
| BPS et UPS | Le patch enregistre le CRC32 de la bonne ROM, et Appliquer le compare pour vous |
| xdelta et VCDIFF | Dépend de la création du patch ; comparez aussi la somme publiée par l'auteur |
| IPS et IPS32 | Aucune ; comparez la somme publiée par l'auteur avec [Checksum de fichier](https://rom-weaver.com/file-checksum) |

Avec IPS, Appliquer peut réussir sans erreur même si la ROM est mauvaise.

## Appliquer plusieurs patchs dans l'ordre

Les patchs s'exécutent de haut en bas. Faites glisser la poignée numérotée pour changer l'ordre, et suivez l'ordre indiqué par les auteurs. Mettez les patchs facultatifs sur **On** ou **Off** uniquement dans les combinaisons testées.

Après un changement d'ordre, d'entrée ou d'interrupteur, vérifiez à nouveau **Propriétés**. Les vérifications d'entrée montrent ce qu'un patch attend avant de s'exécuter. Les vérifications de sortie intégrées montrent ce qu'un patch produit seul, pas forcément le résultat final après plusieurs patchs combinés. Choisissez ce que chaque patch modifie dans **S'applique à** : laissez **Automatic** pour que ROM Weaver détecte la bonne cible (qui affiche ensuite **Original ROM (detected)** une fois les vérifications terminées), ou choisissez **Original ROM** ou **Previous patch's result**.

## Choisir la sortie

1. Sous **Appliquer**, saisissez le nom de fichier sans extension.
2. Gardez le format de la ROM, sauf si vous avez besoin de **.zip**, **.7z** ou d'un format de disque compressé (comme **.chd**). Pour les disques bruts multi-fichiers, **.bin/.cue**, **.gdi**, **.iso** ou **Aucun** (pour un CHD CD non identifié) se téléchargent ensemble dans un seul ZIP non compressé.
3. Ouvrez **Options** pour les réglages de compression, **Output Header**, ou ce qui se passe après le patch (comme **Ouvrir l'émulateur après le patch**).
4. Choisissez **Appliquer et télécharger**.

## Si la ROM ne correspond pas

La carte affiche **Ce patch nécessite une autre ROM** et Appliquer est bloqué. Les causes les plus fréquentes sont :

- une région ou une révision différente de celle de l'auteur ;
- une ROM contenant déjà un autre patch ;
- un en-tête de copieur en trop ou manquant sur une ROM Super Nintendo ;
- des patchs dans le mauvais ordre.

La carte indique **Il nécessite** et **Vous avez ajouté**. Choisissez **Choisir une autre ROM** pour la remplacer. **Appliquer quand même** contourne la vérification sans réparer la ROM : le jeu peut ne pas démarrer ou échouer plus tard. L'option **Appliquer uniquement les ROM dont la somme correspond** dans les **Paramètres** est activée par défaut ; si vous la désactivez, ROM Weaver applique sans s'arrêter.

Si la carte affiche **Patch file is damaged**, téléchargez à nouveau le patch.

[Corriger une erreur de somme de contrôle](fix-checksum-errors.md) parcourt chaque cause dans l'ordre.

## Tester le résultat

Choisissez **Jouer** pour tester la ROM modifiée dans le navigateur, ou ouvrez-la dans votre émulateur. Testez les parties modifiées par le patch : atteindre l'écran titre ne prouve pas que tout fonctionne.

Le [guide complet](../../how-to/apply-rom-patches.md) traite des codes de triche, des weaves, des patchs Dreamcast, de l'audio MSU-1 et de la création d'un patch combiné. Les formats individuels sont détaillés dans [Appliquer un patch BPS](apply-bps-patch-browser.md), [Appliquer un patch IPS](apply-ips-patch-browser.md) et [Appliquer un patch xdelta](apply-xdelta-patch-browser.md).
