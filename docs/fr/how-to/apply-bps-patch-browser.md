# Appliquer un patch BPS à une ROM en ligne

Appliquez un patch BPS avec la page [Appliquer](https://rom-weaver.com/apply-rom-patches). Elle vérifie que votre ROM est celle attendue. Les fichiers restent sur votre appareil.

<!-- START doctoc -->
## Table of contents

- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Appliquer le patch BPS](#appliquer-le-patch-bps)
- [Ce que vérifie un patch BPS](#ce-que-v%C3%A9rifie-un-patch-bps)
- [Si les vérifications échouent](#si-les-v%C3%A9rifications-%C3%A9chouent)
- [Essayer avec les fichiers d'exemple](#essayer-avec-les-fichiers-dexemple)
- [Tester la ROM modifiée](#tester-la-rom-modifi%C3%A9e)
- [Voir aussi](#voir-aussi)

<!-- END doctoc -->

## Ce qu'il vous faut

- Le patch `.bps`. Il ne contient que les modifications, pas le jeu.
- Votre propre copie de la ROM indiquée par l'auteur du patch, avec la même région et la même révision.

Une archive ZIP ou 7z contenant l'un des fichiers fonctionne directement.

## Appliquer le patch BPS

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Déposez la ROM et le fichier `.bps` dans **Entrées**, ou choisissez **Ajouter des fichiers**.
3. Attendez la fin de **Calcul des sommes de contrôle**.
4. Lisez la ligne **Infos du fichier** sur la carte du patch. Elle doit afficher une coche. En vue **Simple**, elle affiche aussi **BPS**.
5. Choisissez **Appliquer et télécharger** et enregistrez la ROM modifiée.

Le téléchargement porte le nom de la ROM et du patch, par exemple `game [hack].sfc`. Votre ROM d'origine reste inchangée. [Choisir la sortie et appliquer](apply-rom-patches.md) traite du nom de fichier, de la sortie ZIP ou 7z et des autres options.

## Ce que vérifie un patch BPS

Un patch BPS enregistre trois sommes de contrôle CRC32 (de courtes empreintes numériques des fichiers), et Appliquer compare chacune pour vous.

| Somme enregistrée | Ce que prouve une correspondance |
| --- | --- |
| Fichier du patch | Le fichier `.bps` est complet et intact |
| ROM source, avec sa taille | Votre ROM est celle que l'auteur a modifiée |
| ROM modifiée, avec sa taille | Le résultat est celui produit par l'auteur |

Ouvrez **Infos du fichier** sur la carte du patch pour voir les valeurs. **Entrée** liste celles de la ROM source et **Résultat du patch** celles de la ROM modifiée. La coche signifie que votre ROM correspond aux valeurs d'entrée.

Appliquer compare la ROM modifiée en dernier et s'arrête avec une erreur si elle diffère.

## Si les vérifications échouent

Avec la mauvaise ROM, la carte du patch indique **Ce patch nécessite une autre ROM**. Elle nomme la ROM requise et celle que vous avez ajoutée. **Appliquer et télécharger** reste bloqué. Pour comparer les valeurs vous-même, ouvrez **Infos du fichier** sur la carte de la ROM : **Calculée** est la vôtre et **Attendue** est ce que le patch exige.

Les causes habituelles sont une mauvaise région ou révision, ou une copie déjà modifiée. Touchez **Choisir une autre ROM** et sélectionnez la bonne ; elle remplace la mauvaise. [Corriger une erreur de somme de contrôle](fix-checksum-errors.md) traite chaque cause dans l'ordre.

**Appliquer quand même** contourne la vérification. Cela ne répare pas la ROM : le résultat peut ne pas fonctionner. Activez **Toujours appliquer quand même, pour chaque patch. Vous pouvez le modifier dans les Paramètres.** avant de confirmer pour ignorer la vérification sur tous les patchs. Pour revérifier, activez **Appliquer uniquement les ROM dont la somme correspond** dans les **Paramètres**.

Si la carte affiche **Patch file is damaged**, téléchargez à nouveau le patch. Ouvrez ensuite le menu **Actions du patch** de la carte et choisissez **Remplacer le patch**. Appliquer ne peut pas vérifier la ROM avec un patch endommagé.

## Essayer avec les fichiers d'exemple

1. Enregistrez [hello-world.nes](https://rom-weaver.com/hello-world.nes), une petite ROM homebrew, et [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), un patch de 34 octets.
2. Ajoutez les deux à [Appliquer](https://rom-weaver.com/apply-rom-patches).
3. Lisez la ligne **Infos du fichier**. Elle affiche une coche : le patch attend le CRC32 `3e30b9b3`, et la ROM le possède.
4. Choisissez **Appliquer et télécharger**.

Le message du jeu passe de `HELLO WORLD` à `ROM WORLD`. La ROM modifiée fait toujours 24 592 octets. Pour la vérifier dans [Checksum de fichier](https://rom-weaver.com/file-checksum), collez `888a122bc19f2146fb459420f99166b3649a7029` dans **Compare with an expected checksum**.

## Tester la ROM modifiée

Une fois Appliquer terminé, choisissez **Jouer** pour lancer le résultat dans le navigateur. [Tester un résultat d'application](test-roms-in-browser.md) explique ce que ce test prouve et ce qu'il ne prouve pas.

## Voir aussi

- [Appliquer plusieurs patchs dans l'ordre](apply-rom-patches.md) : les hacks qui fournissent plusieurs patchs.
- [Convertir BPS en IPS](../../how-to/convert-patch-format-browser.md) : quand un autre outil attend un autre format.
- [Créer un patch ROM](../../how-to/create-rom-patches.md) : publiez votre propre BPS.
- [BPS et autres formats comparés](../../explanation/patch-formats.md#bps) : pourquoi BPS contient des sommes de contrôle.
- [Appliquer des patchs avec la CLI](../../how-to/cli-apply.md) : le même travail depuis un terminal.
- Autres formats : [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) et [xdelta](apply-xdelta-patch-browser.md). Pour le reste, voir [comment patcher une ROM](apply-rom-patches.md).
