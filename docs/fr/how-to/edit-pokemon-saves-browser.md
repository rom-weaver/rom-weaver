# Modifier des sauvegardes Pokémon en ligne

Modifiez une sauvegarde Pokémon dans votre navigateur avec sommes de contrôle réparées. Votre fichier d'origine reste inchangé.

Les sommes de contrôle (les codes de vérification utilisés par les jeux contre la corruption) sont recalculées automatiquement dans le fichier téléchargé.

Cela fonctionne avec les jeux principaux de Rouge et Bleu jusqu'à Rubis Oméga et Saphir Alpha. Les générations I à III et V modifient dresseur, argent et badges. La génération IV modifie identifiants du dresseur, genre, argent et badges (pas le nom du dresseur). La génération VI modifie uniquement l'argent, les Points de combat et les Poké Miles. [Voir quels jeux fonctionnent](#quels-jeux-sont-pris-en-charge).

Il vous faut le fichier de sauvegarde normal du jeu, généralement `.sav` ou `.srm`. Une sauvegarde instantanée d'émulateur (save state) ne fonctionne pas.

<!-- START doctoc -->
## Table of contents

- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Modifier la sauvegarde](#modifier-la-sauvegarde)
- [Tester la sauvegarde modifiée](#tester-la-sauvegarde-modifi%C3%A9e)
- [Puis-je modifier la sauvegarde d'un ROM hack ?](#puis-je-modifier-la-sauvegarde-dun-rom-hack-)
- [Quels jeux sont pris en charge ?](#quels-jeux-sont-pris-en-charge-)
- [Voir aussi](#voir-aussi)

<!-- END doctoc -->

## Ce qu'il vous faut

- Le fichier de sauvegarde normal du jeu (généralement un fichier `.sav` ou `.srm` de votre émulateur). Une sauvegarde instantanée d'émulateur ne fonctionne pas.
- Pour les jeux Nintendo DS, soit un fichier `.sav` brut de 512 Kio, soit un fichier DeSmuME `.dsv`.
- Pour les jeux Game Boy Advance, une sauvegarde d'appareil de triche GameShark SP (`.sps`, `.xps` ou `.gsv`) s'ouvre aussi. La copie modifiée conserve ce format.
- Pour les jeux Nintendo 3DS, le fichier de sauvegarde `main` déchiffré, exporté avec un gestionnaire de sauvegardes 3DS comme Checkpoint (pas copié directement depuis la carte SD de la 3DS). Les fichiers X et Y font 415 232 octets ; ceux de Rubis Oméga et Saphir Alpha font 483 328 octets.

## Modifier la sauvegarde

Pour ouvrir une sauvegarde depuis l'émulateur intégré, voir [Autres façons d'ouvrir une sauvegarde](../../how-to/edit-game-saves.md#other-ways-to-open-a-save). Cette page explique aussi comment choisir le jeu avant d'ajouter le fichier.

1. Ouvrez l'[Éditeur de sauvegardes](https://rom-weaver.com/rom-save-editor) et ajoutez votre fichier de sauvegarde.
2. Choisissez le jeu si l'éditeur le demande. Rouge et Bleu partagent une structure. C'est aussi le cas de Or et Argent, Rubis et Saphir, et Rouge Feu et Vert Feuille.
3. Vérifiez le badge d'état de la sauvegarde (comme **Save data checks out** ou **Valid with warnings**) ainsi que les avertissements éventuels. Si l'édition est bloquée ou affiche **Save data is damaged**, restaurez une sauvegarde de secours fonctionnelle.
4. Utilisez **Trouver une propriété** pour rechercher un champ, comme l'argent ou un badge, et modifiez-le.
5. Sélectionnez **Aperçu des modifications**, puis **Écrire la copie modifiée**. Cela crée le fichier et lance le téléchargement lorsque votre navigateur l'autorise. Si le fichier ne s'est pas téléchargé automatiquement, sélectionnez **Télécharger la copie modifiée**.

L'éditeur met à jour automatiquement les sommes de contrôle de la sauvegarde pour que le jeu continue de l'accepter. Les fichiers restent sur votre appareil.

## Tester la sauvegarde modifiée

Chargez la copie modifiée dans votre émulateur, ou sélectionnez **Choisir une ROM et tester** pour y jouer dans le navigateur. [Tester la copie modifiée](../../how-to/edit-game-saves.md#test-the-edited-copy) traite des deux méthodes.

## Puis-je modifier la sauvegarde d'un ROM hack ?

L'éditeur ne liste que les jeux commerciaux officiels. Une sauvegarde de ROM hack ne s'ouvre que si elle passe les vérifications du jeu commercial. Même si elle s'ouvre, le hack peut stocker ses données à d'autres emplacements. Testez toujours la copie modifiée avant de vous y fier.

<a id="quels-jeux-sont-pris-en-charge"></a>

## Quels jeux sont pris en charge ?

- Game Boy : Rouge, Bleu et Jaune.
- Game Boy Color : Or, Argent et Cristal.
- Game Boy Advance : Rubis, Saphir, Émeraude, Rouge Feu et Vert Feuille.
- Nintendo DS : Diamant, Perle, Platine, HeartGold, SoulSilver, Noir, Blanc, Noir 2 et Blanc 2.
- Nintendo 3DS : X, Y, Rubis Oméga et Saphir Alpha.

Ces profils sont conçus pour les versions commerciales anglaises des jeux. Vous ne pouvez pas modifier les Pokémon de l'équipe ni ceux des boîtes PC. Consultez [Champs modifiables](../../reference/save-editor.md#editable-fields) pour voir ce que chaque génération permet de modifier, comme les objets ou les drapeaux du Pokédex. La génération IV n'a pas de champs Pokédex ni inventaire, et la génération V n'a pas de champs Pokédex.

Les jeux Donjon Mystère, le Jeu de cartes Pokémon et Pokémon Snap ont leurs propres profils. C'est aussi le cas des jeux GameCube Pokémon Colosseum, Pokémon XD et Pokémon Box. Voir [Jeux par plateforme](../../reference/save-editor.md#games-by-platform).

## Voir aussi

- [Utiliser l'éditeur de sauvegardes en ligne](../../how-to/edit-game-saves.md) : reconnaissance, vérifications de sécurité et sauvegardes de secours pour chaque jeu pris en charge.
- [Prise en charge de l'éditeur de sauvegardes](../../reference/save-editor.md) : champs, reconnaissance et règles de sécurité pour chaque génération.
- [Modifier une sauvegarde avec la CLI](../../how-to/cli-save.md) : les mêmes modifications depuis un terminal.
