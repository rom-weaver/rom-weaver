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

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Déposez la ROM d'origine et le patch dans **Entrées**, ou choisissez **Ajouter des fichiers**.
3. Attendez la fin de **Calcul des sommes de contrôle**, puis ouvrez **Vérifications** sur la carte du patch.
4. Choisissez **Appliquer et télécharger** et enregistrez la ROM modifiée.

Votre ROM d'origine reste inchangée. Un fichier `.bps`, `.ips` ou `.ups` est un patch, pas un jeu. L'émulateur n'ouvre que la ROM produite par l'application.

Pas encore de fichiers ? Ouvrez l'[exercice guidé](https://rom-weaver.com/apply-rom-patches?guide=apply) et appuyez sur **Utiliser les fichiers d'exercice** pour charger une ROM homebrew et deux patchs.

## Ce qu'il vous faut

- **ROM d'origine :** votre propre copie du jeu dans la version exacte indiquée par l'auteur du patch.
- **Patch :** le fichier `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` ou un autre [format pris en charge](../../reference/formats.md#patch-formats).

Une archive ZIP, 7z ou RAR contenant l'un des deux fichiers fonctionne sans extraction préalable.

Si le jeu est sur GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, Nintendo DS ou PlayStation 1, lisez le guide de votre console : [GameCube et Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) ou [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Un dump 3DS chiffré et un dump déchiffré sont deux fichiers différents : un patch pour l'un ne fonctionne pas sur l'autre.

Vérifiez dans les notes de l'auteur la région, la révision et la somme de contrôle. Vérifiez aussi si la ROM doit avoir un en-tête. Comparez la somme de contrôle, pas le nom de fichier.

## Ce que vérifie chaque format

| Format | Vérification de la ROM d'origine |
| --- | --- |
| BPS et UPS | Le patch enregistre le CRC32 de la bonne ROM, et Appliquer le compare pour vous |
| xdelta et VCDIFF | Dépend de la création du patch ; comparez aussi la somme publiée par l'auteur |
| IPS et IPS32 | Aucune ; comparez la somme publiée par l'auteur avec [Checksum](https://rom-weaver.com/file-checksum) |

Avec IPS, Appliquer peut réussir sans erreur même si la ROM est mauvaise.

## Appliquer plusieurs patchs dans l'ordre

Les patchs s'exécutent de haut en bas. Faites glisser la poignée numérotée pour changer l'ordre, et suivez l'ordre indiqué par les auteurs. Désactivez un patch pour l'omettre.

Après un changement d'ordre, ouvrez à nouveau **Vérifications**. Un patch peut être prévu pour la ROM d'origine ou pour le résultat du patch précédent. Choisissez-le dans **S'applique à** pour chaque patch, ou laissez **Automatique** pour que rom-weaver le détecte.

## Choisir la sortie

1. Sous **Appliquer**, saisissez le nom de fichier sans extension.
2. Gardez le format de la ROM, sauf si vous avez besoin de **.zip**, **.7z** ou d'un format de disque compressé.
3. Choisissez **Appliquer et télécharger**.

## Si la ROM ne correspond pas

La carte affiche **Ce patch nécessite une autre ROM** et Appliquer est bloqué. Les causes les plus fréquentes sont :

- une région ou une révision différente de celle de l'auteur ;
- une ROM contenant déjà un autre patch ;
- un en-tête de copieur en trop ou manquant sur une ROM Super Nintendo ;
- des patchs dans le mauvais ordre.

La carte indique ce que le patch **Nécessite** et ce que vous avez **Ajouté**. Choisissez **Choisir une autre ROM** pour la remplacer. **Appliquer quand même** contourne la vérification sans réparer la ROM : le jeu peut ne pas démarrer ou échouer plus tard. L'option **Appliquer uniquement les ROM dont la somme correspond** dans les Paramètres est activée par défaut ; si vous la désactivez, rom-weaver applique sans s'arrêter.

Si la carte affiche **Le fichier du patch est endommagé**, téléchargez à nouveau le patch.

[Corriger une erreur de somme de contrôle](fix-checksum-errors.md) parcourt chaque cause dans l'ordre.

## Tester le résultat

Choisissez **Jouer** pour tester la ROM modifiée dans le navigateur, ou ouvrez-la dans votre émulateur. Testez les parties modifiées par le patch : atteindre l'écran titre ne prouve pas que tout fonctionne.

Le [guide complet](../../how-to/apply-rom-patches.md) traite des codes de triche, des patchs Dreamcast, de l'audio MSU-1 et de la création d'un patch combiné. Les formats individuels sont détaillés dans [Appliquer un patch BPS](apply-bps-patch-browser.md), [Appliquer un patch IPS](apply-ips-patch-browser.md) et [Appliquer un patch xdelta](apply-xdelta-patch-browser.md).
