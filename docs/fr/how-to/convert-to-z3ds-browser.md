# Compresser 3DS en Z3DS et ZCCI en ligne

Réduisez la taille des fichiers Nintendo 3DS au format compressé Z3DS dans votre navigateur. Les fichiers restent sur votre appareil.

Ils prennent ainsi moins d'espace tout en continuant de se charger dans des émulateurs comme Azahar.

Les entrées prises en charge sont les jeux sur cartouche (`.3ds`, `.cci`), les paquets d'installation (`.cia`) et les applications autonomes ou homebrew (`.cxi`, `.app`, `.3dsx`). Compresser transforme `.3ds` ou `.cci` en `.zcci`, `.cxi` ou `.app` en `.zcxi`, `.cia` en `.zcia` et `.3dsx` en `.z3dsx`.

<!-- START doctoc -->
## Table of contents

- [Ajouter le fichier Nintendo 3DS](#ajouter-le-fichier-nintendo-3ds)
- [Créer le fichier compressé](#cr%C3%A9er-le-fichier-compress%C3%A9)
- [Essayer avec une cartouche d'exemple](#essayer-avec-une-cartouche-dexemple)
- [Si la conversion échoue](#si-la-conversion-%C3%A9choue)
- [Vérifier le résultat](#v%C3%A9rifier-le-r%C3%A9sultat)

<!-- END doctoc -->

## Ajouter le fichier Nintendo 3DS

1. Ouvrez [Compresser](https://rom-weaver.com/compress-files).
2. Ajoutez un fichier `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` ou `.app` dans **Entrées**. Vous pouvez aussi utiliser **Choisir un fichier Nintendo 3DS** sur cette page, ou le déposer ici pour ouvrir Compresser avec ce fichier.
3. Retirez tout autre fichier d'**Entrées** avant de choisir le format de sortie.

Pour une ROM dans un fichier `.zip`, `.7z` ou un fichier 3DS déjà compressé, ajoutez ce fichier à Compresser. Sélectionnez la ROM à l'intérieur, puis sélectionnez **Ajouter 1 fichier**.

## Créer le fichier compressé

1. Dans **Sortie**, choisissez le format compressé correspondant (**.zcci** pour `.3ds`/`.cci`, **.zcxi** pour `.cxi`/`.app`, **.zcia** pour `.cia` ou **.z3dsx** pour `.3dsx`).
2. Modifiez le nom de sortie si vous le souhaitez (sans l'extension).
3. Gardez le niveau de compression par défaut, ou ouvrez **Options** pour le modifier.
4. Sélectionnez **Compresser et télécharger** (ou **Compresser** sur certains navigateurs mobiles) et attendez la fin.
5. Le fichier compressé se télécharge dès qu'il est prêt. S'il ne s'est pas enregistré automatiquement, sélectionnez le bouton **Download again** (ou **Télécharger**) affiché avec le nom de fichier.

Compresser affiche l'extension compressée exacte qui correspond au fichier ajouté (par exemple, `.3ds` donne **.zcci**, tandis que `.cia` donne **.zcia**). Gardez l'extension attribuée par Compresser. La [référence des noms Z3DS](../../reference/formats.md#z3ds-filename-variants) liste chaque correspondance.

Si le format compressé manque dans **Sortie**, vérifiez l'extension du fichier et ne gardez qu'un seul fichier dans **Entrées**. Renommer une extension de fichier ne convertit pas son contenu, et la compression échoue si le fichier ne contient pas de vraies données 3DS.

## Essayer avec une cartouche d'exemple

[Extrayez](extract-z3ds-browser.md) [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) pour obtenir `practice-cartridge.cci`, un fichier de test de 1 048 576 octets (pas un vrai jeu). Ajoutez-le à Compresser et choisissez **.zcci** pour créer `practice-cartridge.zcci`.

Extrayez votre nouveau fichier et vérifiez `practice-cartridge.cci` dans [Checksum de fichier](https://rom-weaver.com/file-checksum). Sa somme de contrôle SHA-1 (empreinte numérique) est `71a452b2343241da261b0efb08603f1a9b1e3c1c` les deux fois, car Z3DS est sans perte (aucune donnée n'est perdue ni modifiée).

## Si la conversion échoue

| Ce que vous voyez | Que faire |
| --- | --- |
| **.zcci**, **.zcxi**, **.zcia** ou **.z3dsx** manque dans **Sortie** | Gardez un fichier dans **Entrées** et vérifiez que son extension figure dans [la liste ci-dessus](#ajouter-le-fichier-nintendo-3ds). |
| La compression échoue | Le fichier ne contient pas de données 3DS valides, quel que soit son nom. Copiez ou téléchargez à nouveau le fichier d'origine. |
| La page manque de mémoire ou d'espace | Fermez les autres onglets lourds et libérez de l'espace disque, ou utilisez [la compression native](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Vérifier le résultat

Testez le fichier compressé dans un émulateur qui prend en charge son format Z3DS. Gardez le fichier d'origine jusqu'à ce que vous vérifiiez le résultat.

Pour vérifier les données non compressées, [extrayez le fichier compressé](extract-z3ds-browser.md), ajoutez-le à [Checksum de fichier](https://rom-weaver.com/file-checksum) et collez la somme d'origine dans **Compare with an expected checksum**.

Gardez assez d'espace libre pour le fichier d'origine et la sortie compressée. La compression ne retire pas le chiffrement de la console Nintendo (un dump chiffré ne démarrera donc toujours pas dans un émulateur). Elle ne convertit pas non plus un paquet d'installation `.cia` en image de cartouche ; pour cela, suivez [CIA vers CCI](convert-cia-to-cci-browser.md).

Pour appliquer d'abord un mod ou une traduction, [patchez la ROM 3DS](../../how-to/patch-3ds-roms-browser.md) ; la page **Appliquer** peut enregistrer le fichier patché compressé.

[Choisir un format de compression](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) explique la compatibilité Z3DS. Pour les disques GameCube et Wii, utilisez [ISO vers RVZ](convert-to-rvz-browser.md).
