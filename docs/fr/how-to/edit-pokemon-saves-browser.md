# Modifier des sauvegardes Pokémon en ligne

Modifiez les [sauvegardes Pokémon](https://rom-weaver.com/rom-save-editor) des générations I à VI : dresseur, argent et badges, plus Points de combat et Poké Miles en génération VI.

Les objets et les drapeaux du Pokédex dépendent de la génération. Les fichiers restent sur votre appareil.

<!-- START doctoc -->
## Table of contents

- [Quels jeux sont pris en charge ?](#quels-jeux-sont-pris-en-charge-)
- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Modifier la sauvegarde](#modifier-la-sauvegarde)
- [Tester la sauvegarde modifiée](#tester-la-sauvegarde-modifi%C3%A9e)
- [Puis-je modifier la sauvegarde d'un ROM hack ?](#puis-je-modifier-la-sauvegarde-dun-rom-hack-)
- [Voir aussi](#voir-aussi)

<!-- END doctoc -->

## Quels jeux sont pris en charge ?

- Game Boy : Rouge, Bleu et Jaune.
- Game Boy Color : Or, Argent et Cristal.
- Game Boy Advance : Rubis, Saphir, Émeraude, Rouge Feu et Vert Feuille.
- Nintendo DS : Diamant, Perle, Platine, HeartGold, SoulSilver, Noir, Blanc, Noir 2 et Blanc 2.
- Nintendo 3DS : X, Y, Rubis Oméga et Saphir Alpha.

Pour ces jeux, l'éditeur lit les structures des versions commerciales anglaises. Il ne peut pas modifier les Pokémon de l'équipe ni le contenu des boîtes. [Champs modifiables](../../reference/save-editor.md#editable-fields) liste ce que chaque génération expose. La génération IV n'a pas de champs Pokédex ou inventaire. La génération VI ne modifie que l'argent, les Points de combat et les Poké Miles.

Les jeux Donjon Mystère, le Jeu de cartes Pokémon et Pokémon Snap ont leurs propres profils. C'est aussi le cas des jeux GameCube Pokémon Colosseum, Pokémon XD et Pokémon Box. Voir [Jeux par plateforme](../../reference/save-editor.md#games-by-platform).

## Ce qu'il vous faut

- La sauvegarde de batterie du jeu, généralement un fichier `.sav` ou `.srm` de votre émulateur. Un état de sauvegarde d'émulateur ne fonctionne pas.
- Pour les jeux Nintendo DS, la sauvegarde brute de 512 Kio ou un fichier DeSmuME `.dsv`.
- Pour les jeux Game Boy Advance, un export GameShark SP (`.sps`, `.xps` ou `.gsv`) s'ouvre aussi. La copie modifiée garde cet emballage.
- Pour les jeux Nintendo 3DS, le fichier de sauvegarde `main` déchiffré. X et Y utilisent 415 232 octets. Rubis Oméga et Saphir Alpha utilisent 483 328 octets.

## Modifier la sauvegarde

Pour ouvrir une sauvegarde depuis l'émulateur intégré, voir [Autres façons d'ouvrir une sauvegarde](../../how-to/edit-game-saves.md#other-ways-to-open-a-save). Cette page explique aussi comment choisir le jeu avant d'ajouter le fichier.

1. Ouvrez l'[éditeur de sauvegardes](https://rom-weaver.com/rom-save-editor).
2. Ajoutez le fichier de sauvegarde.
3. Choisissez le jeu si l'éditeur le demande. Rouge et Bleu partagent une structure. C'est aussi le cas de Or et Argent, Rubis et Saphir, et Rouge Feu et Vert Feuille.
4. Vérifiez le résultat d'intégrité. Si les vérifications bloquent l'édition, restaurez une sauvegarde connue comme valide.
5. Utilisez **Trouver une propriété** pour trouver un champ, comme l'argent ou un badge.
6. Modifiez les champs, puis sélectionnez **Aperçu des modifications**.
7. Sélectionnez **Écrire la copie modifiée**. Si le fichier n'a pas été enregistré, sélectionnez **Télécharger la copie modifiée**.

L'éditeur répare les sommes de contrôle de la sauvegarde. Votre fichier d'origine reste inchangé.

## Tester la sauvegarde modifiée

Chargez la copie dans votre émulateur, ou sélectionnez **Choisir une ROM et tester** pour y jouer dans le navigateur. [Tester la copie modifiée](../../how-to/edit-game-saves.md#test-the-edited-copy) traite des deux méthodes.

## Puis-je modifier la sauvegarde d'un ROM hack ?

L'éditeur ne liste que les jeux commerciaux. Une sauvegarde de hack s'ouvre seulement si elle passe les vérifications du jeu commercial. Les réussir ne prouve pas que le hack utilise les mêmes emplacements de données. Testez la copie modifiée avant de vous y fier.

## Voir aussi

- [Utiliser l'éditeur de sauvegardes en ligne](../../how-to/edit-game-saves.md) : reconnaissance, vérifications de sécurité et sauvegardes de secours pour chaque jeu pris en charge.
- [Prise en charge de l'éditeur de sauvegardes](../../reference/save-editor.md) : champs, reconnaissance et règles d'intégrité pour chaque génération.
- [Modifier une sauvegarde avec la CLI](../../how-to/cli-save.md) : les mêmes modifications depuis un terminal.
