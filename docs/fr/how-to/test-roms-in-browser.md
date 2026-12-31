# Jouer et tester des ROM en ligne

Émulez et testez des ROM locales et des jeux modifiés dans le navigateur avec l'émulateur de rom-weaver, sans envoi ni compte. Les sauvegardes restent locales.

<!-- START doctoc -->
## Table of contents

- [Systèmes pris en charge](#syst%C3%A8mes-pris-en-charge)
- [Charger une ROM](#charger-une-rom)
- [Tester des ROM jouées](#tester-des-rom-jou%C3%A9es)
- [Sauvegardes et enregistrement](#sauvegardes-et-enregistrement)
- [Exporter et restaurer une sauvegarde](#exporter-et-restaurer-une-sauvegarde)
- [Plein écran et autres fonctions](#plein-%C3%A9cran-et-autres-fonctions)
- [Audio MSU-1, serveur et stockage](#audio-msu-1-serveur-et-stockage)

<!-- END doctoc -->

## Systèmes pris en charge

L'émulateur navigateur repose sur EmulatorJS et joue les jeux pour ces systèmes :

- Nintendo : NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube et Wii.
- Sega : Master System, Game Gear, Mega Drive, 32X et Saturn.
- Atari : 2600, 7800 et Lynx.
- NEC : PC Engine, TurboGrafx-16 et SuperGrafx.
- SNK : Neo Geo Pocket et Neo Geo Pocket Color.
- Bandai : WonderSwan et WonderSwan Color.
- Sony : PlayStation, PlayStation 2 et PSP.

Pour Dreamcast ou Sega CD, utilisez un émulateur de cette plateforme. Le fait que rom-weaver convertisse, patche ou identifie une ROM ne signifie pas que le lecteur navigateur la prend en charge. La [prise en charge de l'émulateur navigateur](../../reference/formats.md#browser-emulator-support) liste les limites exactes des plateformes et des cœurs.

## Charger une ROM

1. Ouvrez l'[émulateur ROM](https://rom-weaver.com/rom-emulator).
2. Déposez une ROM sur **Charger un jeu**, ou sélectionnez cette zone pour choisir un fichier.
3. Si le lecteur affiche **DÉMARRER LE JEU**, sélectionnez-le. Sur les appareils tactiles, un appui peut être nécessaire avant la lecture.
4. Utilisez la barre de contrôle sous le jeu, ou au-dessus sur un appareil tactile. **Menu** met le jeu en pause et s'ouvre à côté. Sélectionnez **Reprendre**, ou **Menu** à nouveau, pour revenir.

Le menu contient les sections **Jouer**, **États de sauvegarde**, **Sauvegarde du jeu**, **Image**, **Capture**, **Contrôles**, **Cheats** et **Options du cœur**. Un lecteur étroit choisit la section dans une liste. La recherche de réglages parcourt toutes les sections.

Changer d'application ou d'onglet, ou verrouiller l'écran, met le jeu et son son en pause. Ils reprennent à votre retour si le jeu jouait. Sur Safari, le son peut rester coupé jusqu'à votre prochain appui après le retour. Sur iPhone et iPad, le jeu garde son son en mode silencieux.

Vous pouvez aussi ajouter une archive ZIP ou 7z. Si l’archive contient plusieurs ROM, choisissez celle à lancer. La feuille de pistes et ses pistes forment un seul choix. Un CHD PlayStation, Mega Drive ou Genesis s'ouvre sans extraction, tout comme un CHD PlayStation 2. Un CHD identifié comme Sega CD ou Mega-CD n'a pas de cœur intégré et ne joue pas.

Si vous avez besoin d'un fichier d'exemple, ouvrez l'[émulateur ROM guidé](https://rom-weaver.com/rom-emulator?guide=play). Il charge une minuscule ROM NES homebrew de ce projet.

## Tester des ROM jouées

Pour vérifier qu'un patch fonctionne, envoyez le résultat de Appliquer directement au lecteur navigateur :

1. Chargez votre ROM et les patchs sur la [page Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Sous **Options**, laissez **Ouvrir l'émulateur après l'application** sur **Avec un bouton** (ou choisissez **Automatiquement**), puis appliquez les patchs.
3. Après Appliquer, choisissez **Jouer**. Si le bouton est désactivé parce que la plateforme ne peut pas être testée, utilisez un autre émulateur ou le matériel cible.
4. Jouez assez loin pour exercer le contenu modifié.
5. Revenez à Appliquer et téléchargez le résultat si vous ne l'avez pas encore téléchargé.

Un test d'émulateur ne prouve pas que chaque partie d'un patch fonctionne. Gardez l'original propre et testez les chemins importants sur le matériel cible quand c'est possible. Confirmez le dump exact avec [Checksum](../../how-to/checksum-roms-browser.md) ou [Identifier](../../how-to/identify-roms-browser.md) ; jouer avec succès ne vérifie pas la somme de contrôle.

## Sauvegardes et enregistrement

**Enregistrer** dans la barre du lecteur stocke un état de sauvegarde dans le prochain emplacement libre. Quand les neuf emplacements sont utilisés, **Enregistrer** remplace l'emplacement encadré. Sélectionnez **Charger** pour voir les emplacements en images, puis une image pour y revenir. **Annuler** annule une sauvegarde, un chargement ou une suppression. Un message avec **Annuler** reste affiché jusqu'à ce que vous le fermiez, fassiez une autre action annulable ou enregistriez par-dessus l'emplacement qu'il restaure. **Annuler** après un chargement ou un redémarrage supprime la progression faite depuis.

rom-weaver 0.30.0 a remplacé l’émulateur et les cœurs de tous les systèmes. La partie risque de mal reprendre si vous chargez un état de sauvegarde créé avec une version antérieure. Les sauvegardes effectuées dans le jeu ne sont pas concernées.

Dans **États de sauvegarde**, sélectionnez le nom d'un emplacement pour le remplacer, le télécharger ou le supprimer. **Enregistrer ici ensuite** définit où écrira la prochaine sauvegarde. L'entrée **Où vous vous êtes arrêté** conserve la position du dernier **Arrêter**. **Charger un fichier d'état** charge un état téléchargé. Les raccourcis de l'émulateur utilisent les mêmes emplacements.

La sauvegarde du jeu (SRAM) est enregistrée pendant que vous jouez. Sous **Sauvegarde du jeu**, vous voyez les sauvegardes récentes et pouvez en choisir une plus ancienne pour redémarrer depuis celle-ci. **Sauvegardes à conserver** définit combien d'entrées la liste garde : 3, 5, 10 ou 20. Vous pouvez aussi y exporter ou importer un fichier de sauvegarde. PlayStation 2, PSP, GameCube, Wii et Nintendo 3DS enregistrent sur une carte commune ou dans des dossiers et n'ont pas cette liste.

Les états de sauvegarde et la SRAM restent dans ce navigateur. Chaque sauvegarde utilise le SHA-1 de la ROM comme identifiant ; la même ROM retrouve donc sa sauvegarde même après renommage du fichier. Un disque PlayStation, Saturn ou GameCube retrouve aussi sa sauvegarde après compression ou extraction, par exemple de BIN vers CHD ou d'ISO vers RVZ. Les [identifiants de sauvegarde navigateur](../../reference/formats.md#browser-save-ids) listent les formats qui partagent une sauvegarde.

## Exporter et restaurer une sauvegarde

Exportez une sauvegarde avant d'effacer les données du navigateur ou de passer à un autre navigateur. Les sauvegardes en jeu de la Nintendo 3DS sont stockées dans des dossiers et ne figurent pas sous **Sauvegardes de l'émulateur**.

1. Chargez la ROM sur la [page de l'émulateur ROM](https://rom-weaver.com/rom-emulator).
2. Créez un état de sauvegarde depuis la barre du lecteur, ou sauvegardez dans le jeu.
3. Ouvrez **Paramètres**, puis **Sauvegardes et stockage**. Sur téléphone, ouvrez **Menu** → **Stockage**.
4. Trouvez la ROM sous **Sauvegardes de l'émulateur**.
5. Sélectionnez **Exporter** et gardez le fichier ZIP téléchargé.

Pour restaurer la sauvegarde dans un navigateur qui a la même ROM, ouvrez **Paramètres** → **Sauvegardes et stockage**, choisissez **Importer une sauvegarde**, le ZIP exporté et **Importer**. Confirmez que le nom de ROM et le SHA-1 apparaissent sous **Sauvegardes de l'émulateur**, puis chargez la même ROM dans l'émulateur. La sauvegarde du jeu se charge automatiquement ; pour un état de sauvegarde, sélectionnez **Charger** dans la barre du lecteur, puis l'image de l'emplacement.

La sauvegarde importée ne remplace la partie que si elle en contient une. Les emplacements absents de la sauvegarde restent sur cet appareil. Ces règles valent aussi pour les copies en conflit. De plus, lorsque vous importez une copie en conflit, chaque emplacement occupé conserve l’état le plus récent. Si l’une des deux dates manque, l’appareil garde son état local.

**Exporter toutes les sauvegardes** dans **Sauvegardes et stockage** sauvegarde chaque jeu. Gardez le fichier ZIP séparé des données du navigateur. Il contient une sauvegarde JSON par jeu. Un jeu dont la sauvegarde ne peut pas être exportée manque dans l'archive et est nommé dans le panneau. Importez le fichier ZIP pour restaurer toutes les sauvegardes qu'il contient ; la page indique le nombre de sauvegardes importées. Vous pouvez aussi déposer un fichier ZIP ou JSON exporté sur n'importe quelle page ; **Sauvegardes et stockage** s'ouvre avec le fichier prêt à être importé.

## Plein écran et autres fonctions

Sélectionnez **Plein écran** dans la barre du lecteur pour passer en plein écran, et **Quitter** pour en sortir. Avec une souris, la barre flotte au-dessus de l'image et se masque après 3 secondes sans mouvement. Sur iPhone et iPad, le bouton utilise un lecteur sur tout l'écran visible ; Safari ne propose pas le plein écran pour ce type de contenu. Un lecteur étroit affiche moins de boutons ; les autres actions sont dans **Menu**.

Sélectionnez **Choisir une autre ROM** pour remplacer le jeu actuel. Sélectionnez **Arrêter** dans la barre du lecteur pour arrêter le jeu. rom-weaver conserve votre position et la sauvegarde du jeu, et garde la ROM : **Reprendre** vous ramène au même endroit, **Démarrer depuis le début** relance le jeu. Après avoir rechargé ou fermé la page, ajoutez à nouveau la même ROM pour retrouver **Reprendre**.

Un jeu en pause de plus de 128 Mio, comme une image de disque, se ferme lorsqu'une autre action commence, par exemple Appliquer ou Compresser. Il se ferme aussi lorsque vous ajoutez plus de 1 Gio de fichiers d'un coup sur une autre page. Une bannière sur les autres pages prévient tant qu'un tel jeu est en pause. La sauvegarde du jeu est conservée, mais la progression depuis la dernière sauvegarde du jeu est perdue ; rechargez le jeu pour continuer.

## Audio MSU-1, serveur et stockage

L'émulateur prend aussi en charge les packs audio MSU-1 pour les jeux Super Nintendo, les ROM d'un dossier local et de votre propre serveur, ainsi que l'enregistrement sur des serveurs WebDAV. Ces fonctions, d'autres réglages et le dépannage des jeux qui ne démarrent pas sont décrits dans le [guide complet](../../how-to/test-roms-in-browser.md).

En cas de problème d'espace, fermez les autres onglets lourds, libérez de l'espace disque ou désactivez **Stocker les sauvegardes de l'émulateur sur cet appareil** dans les **Paramètres**. Les nouveaux états de sauvegarde et la SRAM ne sont alors plus enregistrés ; les sauvegardes existantes restent sous **Sauvegardes et stockage** jusqu'à leur suppression.
