# Jouer et tester des ROM en ligne

Émulez, jouez et testez des ROM locales et jeux modifiés via l'[Émulateur ROM](https://rom-weaver.com/rom-emulator) intégré au navigateur, sans envoi ni compte.

Testez vos jeux avant de les télécharger. Les sauvegardes restent locales sur votre appareil.

<!-- START doctoc -->
## Table of contents

- [Systèmes pris en charge](#syst%C3%A8mes-pris-en-charge)
- [Charger une ROM](#charger-une-rom)
- [Tester des ROM jouées](#tester-des-rom-jou%C3%A9es)
- [Sauvegardes et enregistrement](#sauvegardes-et-enregistrement)
- [Exporter et restaurer une sauvegarde](#exporter-et-restaurer-une-sauvegarde)
- [Plein écran et autres fonctions](#plein-%C3%A9cran-et-autres-fonctions)
- [Jouer avec un ami](#jouer-avec-un-ami)
- [Audio MSU-1, serveur et stockage](#audio-msu-1-serveur-et-stockage)

<!-- END doctoc -->

## Systèmes pris en charge

L'émulateur intégré du navigateur lit les jeux de ces systèmes :

- Nintendo : NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube (image de disque ou programme autonome `.dol`) et Wii.
- Sega : Master System, Game Gear, Mega Drive, 32X et Saturn.
- Atari : 2600, 7800 et Lynx.
- NEC : PC Engine, TurboGrafx-16 et SuperGrafx.
- SNK : Neo Geo Pocket et Neo Geo Pocket Color.
- Bandai : WonderSwan et WonderSwan Color.
- Sony : PlayStation, PlayStation 2 et PSP.

Les jeux PlayStation 2 et Saturn utilisent des micrologiciels de démarrage intégrés (fichiers BIOS) : vous n'avez donc pas besoin d'ajouter les vôtres. Pour Dreamcast ou Sega CD, utilisez un émulateur de cette console. Le fait que ROM Weaver convertisse, patche ou identifie une ROM ne signifie pas que le lecteur navigateur la prend en charge. La [prise en charge de l'émulateur](../../reference/emulator-support.md) (en anglais) liste les limites exactes des plateformes et des cœurs. Des guides dédiés couvrent [PlayStation 2](../../how-to/play-ps2-games-browser.md), [GameCube et Wii](../../how-to/play-gamecube-wii-games-browser.md) et [Nintendo 3DS](../../how-to/play-3ds-roms-browser.md) (en anglais).

## Charger une ROM

1. Ouvrez l'[Émulateur ROM](https://rom-weaver.com/rom-emulator).
2. Déposez une ROM sur **Load a game**, ou sélectionnez cette zone pour choisir un fichier. Une archive ZIP ou 7z fonctionne aussi ; si elle contient plusieurs jeux, choisissez-en un. Une feuille `.cue` et ses fichiers de pistes `.bin` comptent comme un seul choix.
3. Si le lecteur affiche **Play**, sélectionnez-le. Sur les appareils tactiles, un appui peut être nécessaire avant la lecture.
4. Utilisez la barre de contrôle à côté du jeu pour sauvegarder, charger ou ouvrir **Menu**. **Menu** met le jeu en pause. Sélectionnez **Resume**, ou **Menu** à nouveau, pour revenir.

**Menu** contient les sections **Play**, **Save states**, **In-game save**, **Picture**, **Capture**, **Controls**, **Cheats** et **Core options**. **Find a setting** parcourt toutes ces sections.

Changer d'application ou d'onglet, ou verrouiller l'écran, met le jeu et son son en pause. Ils reprennent à votre retour si le jeu jouait. Sur Safari, le son peut rester coupé jusqu'à votre prochain appui après le retour. Sur iPhone et iPad, le jeu garde son son en mode silencieux.

Un CHD PlayStation, Mega Drive (Genesis) ou PlayStation 2 s'ouvre sans extraction ; un CHD d'un autre système, dont Saturn, est d'abord extrait. Un CHD identifié comme Sega CD ou Mega-CD n'a pas de cœur intégré et ne joue pas.

Si vous avez besoin d'un fichier d'exemple, ouvrez l'[Émulateur ROM guidé](https://rom-weaver.com/rom-emulator?guide=play). Il charge une minuscule ROM NES homebrew de ce projet.

## Tester des ROM jouées

Pour vérifier qu'un patch fonctionne, envoyez le résultat d'Appliquer directement au lecteur navigateur :

1. Chargez votre ROM et les patchs sur la [page Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Sous **Options**, laissez **Ouvrir l'émulateur après le patch** sur **Avec un bouton** (ou choisissez **Automatiquement**), puis appliquez les patchs.
3. Après Appliquer, choisissez **Jouer**. Si le bouton est désactivé parce que la plateforme ne peut pas être testée, utilisez un autre émulateur ou le matériel cible.
4. Jouez assez loin pour exercer le contenu modifié.
5. Revenez à Appliquer et téléchargez le résultat si vous ne l'avez pas encore téléchargé.

Un test d'émulateur ne prouve pas que chaque partie d'un patch fonctionne. Gardez l'original propre et testez les chemins importants sur le matériel cible quand c'est possible. Confirmez le dump exact avec [Checksum](../../how-to/checksum-roms-browser.md) ou [Identifier](../../how-to/identify-roms-browser.md) ; jouer avec succès ne vérifie pas la somme de contrôle.

## Sauvegardes et enregistrement

ROM Weaver conserve deux types de progression : les **états de sauvegarde** (instantanés immédiats de l'émulateur à votre moment exact) et les **sauvegardes en jeu** (sauvegardes faites dans le jeu lui-même, souvent appelées SRAM).

**Save** dans la barre du lecteur stocke un état de sauvegarde dans le prochain emplacement libre. Quand les neuf emplacements sont utilisés, **Save** remplace l'emplacement encadré. Sélectionnez **Load** pour voir les emplacements en images et en choisir une pour y revenir. **Undo** annule une sauvegarde, un chargement ou une suppression.

Un message avec **Undo** reste affiché jusqu'à ce que vous le fermiez, fassiez une autre action annulable ou enregistriez par-dessus l'emplacement qu'il restaure. **Undo** après un chargement ou un redémarrage supprime la progression faite depuis.

Remarque : ROM Weaver 0.30.0 a mis à jour ses moteurs d'émulation (cœurs) ; les états de sauvegarde d'une version antérieure peuvent donc ne pas se charger, mais les sauvegardes en jeu ne sont pas affectées.

Dans **Save states**, sélectionnez le nom d'un emplacement pour le remplacer, le télécharger ou le supprimer. **Save here next** définit où écrira la prochaine sauvegarde. L'entrée **Where you stopped** conserve la position du dernier **Stop**. **Load a state file** charge un état téléchargé. Les raccourcis de l'émulateur utilisent les mêmes emplacements.

La sauvegarde du jeu (SRAM) est enregistrée pendant que vous jouez. Sous **In-game save**, vous voyez les sauvegardes récentes et pouvez en choisir une plus ancienne pour redémarrer depuis celle-ci. **Saves to keep** définit combien d'entrées la liste garde : 3, 5, 10 ou 20. Vous pouvez aussi y exporter ou importer un fichier de sauvegarde. PlayStation 2, PSP, GameCube, Wii et Nintendo 3DS enregistrent sur une carte commune ou dans des dossiers et n'ont pas cette liste.

Les états de sauvegarde et la SRAM restent dans ce navigateur. Chaque sauvegarde utilise la somme SHA-1 de la ROM comme identifiant ; la même ROM retrouve donc sa sauvegarde même après renommage du fichier.

Un disque PlayStation, Saturn ou GameCube retrouve aussi sa sauvegarde après compression ou extraction, par exemple de BIN vers CHD ou d'ISO vers RVZ. Les [identifiants de sauvegarde navigateur](../../reference/emulator-support.md#browser-save-ids) (en anglais) listent les formats qui partagent une sauvegarde. La carte au-dessus du lecteur affiche le titre du jeu, ou le nom de fichier s'il n'est pas identifié. Ouvrez-y **Propriétés** pour voir le SHA-1 complet, ou l'identifiant de sauvegarde d'un disque.

## Exporter et restaurer une sauvegarde

Exportez une sauvegarde avant d'effacer les données du navigateur ou de passer à un autre navigateur. Les sauvegardes en jeu de la Nintendo 3DS sont stockées dans des dossiers et ne figurent pas sous **Emulator saves**.

1. Chargez la ROM sur la [page Émulateur ROM](https://rom-weaver.com/rom-emulator).
2. Créez un état de sauvegarde depuis la barre du lecteur, ou sauvegardez dans le jeu.
3. Ouvrez **Paramètres**, puis **Saves & storage**. Sur téléphone, ouvrez **Menu** → **Stockage**.
4. Trouvez la ROM sous **Emulator saves**.
5. Sélectionnez **Export** et gardez le fichier ZIP téléchargé.

Pour restaurer la sauvegarde dans un navigateur qui a la même ROM, ouvrez **Paramètres** → **Saves & storage**, choisissez **Import save**, le ZIP exporté et **Import**. Confirmez que le nom de ROM et le SHA-1 apparaissent sous **Emulator saves**, puis chargez la même ROM dans l'émulateur. La sauvegarde en jeu se charge automatiquement ; pour un état de sauvegarde, sélectionnez **Load** dans la barre du lecteur, puis l'image de l'emplacement. Pour importer une sauvegarde non compressée (`.srm`, `.sav` ou `.state`), choisissez **SRAM** (sauvegarde en jeu) ou **Save state** (avec son emplacement), puis saisissez le SHA-1 ou l'identifiant de sauvegarde du disque copié depuis le panneau d'empreinte au-dessus de l'écran du lecteur.

La sauvegarde importée ne remplace la sauvegarde en jeu que si elle en contient une. Les emplacements absents de la sauvegarde restent sur cet appareil. Ces règles valent aussi pour les copies en conflit. De plus, lorsque vous importez une copie en conflit, chaque emplacement occupé conserve l'état le plus récent. Si l'une des deux dates manque, l'appareil garde son état local.

**Export all saves** (ou **Export saves & settings** si vous avez des réglages personnalisés) dans **Saves & storage** sauvegarde chaque jeu. Gardez le fichier ZIP séparé des données du navigateur. Il contient une sauvegarde JSON par jeu. Un jeu dont la sauvegarde ne peut pas être exportée manque dans l'archive et est nommé dans le panneau. Importez le fichier ZIP pour restaurer toutes les sauvegardes qu'il contient ; la page indique le nombre de sauvegardes importées. Vous pouvez aussi déposer un fichier ZIP ou JSON exporté sur n'importe quelle page ; **Saves & storage** s'ouvre avec le fichier prêt à être importé.

## Plein écran et autres fonctions

Sélectionnez **Full** dans la barre du lecteur pour passer en plein écran, et **Exit** pour en sortir. Avec une souris, la barre flotte au-dessus de l'image et se masque après 3 secondes sans mouvement. Sur iPhone et iPad, le bouton utilise un lecteur sur tout l'écran visible ; Safari ne propose pas le plein écran pour ce type de contenu. Un lecteur étroit affiche moins de boutons ; les autres actions sont dans **Menu**.

Sélectionnez **Choisir une autre ROM** pour remplacer le jeu actuel. Sélectionnez **Stop** dans la barre du lecteur pour arrêter le jeu. ROM Weaver conserve votre position et la sauvegarde du jeu, et garde la ROM : **Resume** vous ramène au même endroit, **Start from the beginning** relance le jeu. Après avoir rechargé ou fermé la page, ajoutez à nouveau la même ROM pour retrouver **Resume**.

Un jeu en pause de plus de 128 Mio, comme une image de disque, se ferme lorsqu'une autre action commence, par exemple Appliquer ou Compresser. Il se ferme aussi lorsque vous ajoutez plus de 1 Gio de fichiers d'un coup sur une autre page. Une bannière sur les autres pages prévient tant qu'un tel jeu est en pause. La sauvegarde du jeu est conservée, mais la progression depuis la dernière sauvegarde du jeu est perdue ; rechargez le jeu pour continuer.

## Jouer avec un ami

Deux personnes peuvent jouer au même jeu par internet. Le jeu tourne sur votre appareil. L'autre personne le voit en vidéo et joue en tant que joueur 2 ; elle n'a donc besoin d'aucune ROM. Cette fonction est en alpha et peut ne pas marcher sur tous les appareils ou réseaux.

1. Ouvrez **Paramètres** et activez **Activer les outils alpha**.
2. Lancez un jeu à deux joueurs.
3. Sélectionnez **Menu**. Sous **Play**, trouvez **Jouer avec un ami (alpha)** et sélectionnez **Inviter**.
4. Envoyez le lien affiché sous le lecteur. Gardez la page ouverte et visible : en arrière-plan, le jeu se met en pause.
5. L'autre personne ouvre le lien et sélectionne **Rejoindre**. Elle n'a pas besoin d'activer les outils alpha.

Sélectionnez **Arrêter le partage** pour terminer. Redémarrer ou arrêter le jeu coupe aussi la connexion.

Si la connexion échoue, essayez un autre réseau, comme le Wi-Fi de la maison. Certains réseaux mobiles, d'entreprise et d'hôtel refusent une connexion directe. [Playing with a friend](../../legal/privacy.md#playing-with-a-friend) (en anglais) indique quelles données sont visibles.

## Audio MSU-1, serveur et stockage

L'émulateur prend aussi en charge les packs audio MSU-1 (ajoutés sous l'étape **2 Play** au-dessus de l'écran) pour les jeux Super Nintendo, les ROM d'un dossier local (dans Chrome, Edge, Brave et autres navigateurs Chromium) et de votre propre serveur (HTTPS avec CORS activé), ainsi que l'enregistrement sur des serveurs WebDAV. Ces fonctions, d'autres réglages et le dépannage des jeux qui ne démarrent pas (comme l'activation de l'accélération matérielle pour WebGL 2) sont décrits dans le [guide complet](../../how-to/test-roms-in-browser.md).

En cas de problème d'espace, fermez les autres onglets lourds, libérez de l'espace disque ou désactivez **Stocker les sauvegardes de l'émulateur sur cet appareil** dans **Paramètres**. Les nouveaux états de sauvegarde et la SRAM ne sont alors plus enregistrés ; les sauvegardes existantes restent sous **Saves & storage** jusqu'à leur suppression.
