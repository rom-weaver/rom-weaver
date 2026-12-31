# Appliquer un patch IPS à une ROM en ligne

Appliquez un patch IPS à une ROM avec la page [Appliquer](https://rom-weaver.com/apply-rom-patches) de rom-weaver. Un patch IPS ne peut pas indiquer quelle ROM il attend : vérifiez la ROM d'abord.

Les fichiers restent sur votre appareil.

<!-- START doctoc -->
## Table of contents

- [Ce qu'il vous faut](#ce-quil-vous-faut)
- [Appliquer le patch IPS](#appliquer-le-patch-ips)
- [Vérifier la ROM vous-même](#v%C3%A9rifier-la-rom-vous-m%C3%AAme)
- [En-têtes et patchs IPS](#en-t%C3%AAtes-et-patchs-ips)
- [IPS32 et grandes ROM](#ips32-et-grandes-rom)
- [Essayer avec les fichiers d'exemple](#essayer-avec-les-fichiers-dexemple)
- [Tester la ROM modifiée](#tester-la-rom-modifi%C3%A9e)
- [Voir aussi](#voir-aussi)

<!-- END doctoc -->

## Ce qu'il vous faut

- Le patch `.ips` ou `.ips32`. Il ne contient que les modifications, pas le jeu.
- Votre propre copie de la ROM indiquée par l'auteur du patch.
- Les notes de l'auteur : région, révision, nécessité éventuelle d'un en-tête de copieur supplémentaire de 512 octets sur la ROM, et une somme de contrôle (empreinte numérique du fichier) s'il en fournit une.

Une archive ZIP ou 7z contenant l'un des fichiers fonctionne directement.

## Appliquer le patch IPS

1. Ouvrez [Appliquer](https://rom-weaver.com/apply-rom-patches).
2. Déposez la ROM et le fichier `.ips` dans **Entrées**, ou choisissez **Ajouter des fichiers**.
3. Attendez la fin de **Calcul des sommes de contrôle**.
4. [Vérifiez la ROM vous-même](#vérifier-la-rom-vous-même). La ligne **Infos du fichier** de la carte du patch affiche **Prêt, non vérifié** pour n'importe quelle ROM, car le patch ne contient aucune somme à comparer. En vue **Simple**, elle affiche aussi **IPS**.
5. Choisissez **Appliquer et télécharger** et enregistrez la ROM modifiée.

Le téléchargement porte le nom de la ROM et du patch, par exemple `game [hack].sfc`. Votre ROM d'origine reste inchangée. [Choisir la sortie et appliquer](apply-rom-patches.md) traite du nom de fichier, de la sortie ZIP ou 7z et des autres options.

## Vérifier la ROM vous-même

Un patch IPS n'enregistre aucune somme de contrôle de la ROM, du résultat ni de lui-même. Appliquer modifie une mauvaise ROM sans avertissement. Un téléchargement terminé ne prouve pas que la ROM était la bonne.

Lorsque l'auteur fournit un CRC32, un MD5 ou un SHA-1, laissez Appliquer le comparer :

1. Ouvrez **Infos du fichier** sur la carte du patch.
2. À côté de **Input: Original ROM (detected)** (ou **Input: Automatic detection**), ouvrez **Add** et choisissez le type de somme de contrôle.
3. Collez la valeur de l'auteur et appuyez sur Entrée.

La bonne ROM affiche **Correspond à la ROM**. Une mauvaise ROM affiche **Ce patch nécessite une autre ROM** et bloque **Appliquer et télécharger**. [Corriger une erreur de somme de contrôle](fix-checksum-errors.md) liste les causes ; une nouvelle ROM déposée dans **Entrées** remplace la mauvaise.

Si l'auteur ne fournit aucune somme, vérifiez la région et la révision d'après ses notes. [Testez ensuite le résultat](#tester-la-rom-modifiée) avant de vous y fier.

## En-têtes et patchs IPS

Certains dumps de cartouche commencent par un en-tête de copieur (512 octets supplémentaires ajoutés par d'anciens appareils de sauvegarde). Il décale chaque position où le patch IPS écrit.

rom-weaver lit le patch pour déceler la forme qu'il attend. Un indice n'est pas une preuve. Gardez le choix automatique dans **ROM header** sauf indication contraire de l'auteur ; [Différences d'en-tête de cartouche](fix-checksum-errors.md#différences-den-tête-de-cartouche) traite des réglages.

## IPS32 et grandes ROM

Un patch IPS ne peut pas commencer une modification à 16 Mio ou au-delà. Les patchs pour fichiers plus grands utilisent IPS32, avec l'extension `.ips32`. Les étapes ci-dessus valent pour les deux.

## Essayer avec les fichiers d'exemple

1. Enregistrez [hello-world.nes](https://rom-weaver.com/hello-world.nes), une petite ROM homebrew, et [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), un patch de 18 octets.
2. Ajoutez les deux à [Appliquer](https://rom-weaver.com/apply-rom-patches).
3. Ouvrez **Infos du fichier** sur la carte du patch. À côté de **Input: Original ROM (detected)** (ou **Input: Automatic detection**), ouvrez **Add**, choisissez **CRC32**, et collez `3e30b9b3`. Le patch IPS ne peut pas le vérifier pour vous : cela permet à Appliquer de le faire.
4. Choisissez **Appliquer et télécharger**.

Le message du jeu passe de `HELLO WORLD` à `ROM WORLD`. La ROM modifiée fait toujours 24 592 octets. Pour la vérifier dans [Checksum de fichier](https://rom-weaver.com/file-checksum), collez `888a122bc19f2146fb459420f99166b3649a7029` dans **Compare with an expected checksum**.

## Tester la ROM modifiée

Une fois Appliquer terminé, choisissez **Jouer** pour lancer le résultat dans le navigateur. [Tester un résultat d'application](test-roms-in-browser.md) explique ce que ce test prouve et ce qu'il ne prouve pas.

## Voir aussi

- [Appliquer plusieurs patchs dans l'ordre](apply-rom-patches.md) : les hacks qui fournissent plusieurs patchs.
- [Convertir IPS en BPS](../../how-to/convert-patch-format-browser.md) : ajoutez des sommes de contrôle à un patch que vous publiez.
- [Créer un patch ROM](../../how-to/create-rom-patches.md) : publiez votre propre IPS.
- [IPS et autres formats comparés](../../explanation/patch-formats.md#ips-and-ips32) : pourquoi IPS n'a pas de vérifications.
- [Appliquer des patchs avec la CLI](../../how-to/cli-apply.md) : le même travail depuis un terminal.
- Autres formats : [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) et [xdelta](apply-xdelta-patch-browser.md). Pour le reste, voir [comment patcher une ROM](apply-rom-patches.md).
