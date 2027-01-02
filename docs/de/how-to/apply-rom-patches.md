# ROMs patchen: BPS, IPS, UPS und xdelta

Wende eine Übersetzung, einen ROM-Hack oder einen anderen Patch auf deine eigene Spielkopie an – mit dem kostenlosen [Online-ROM-Patcher](https://rom-weaver.com/apply-rom-patches). Keine Uploads.

Gerade kein Spiel zur Hand? [Übe mit bereitgestellten Dateien](../../tutorials/first-patch.md) (auf Englisch) oder öffne die [geführte Übung](https://rom-weaver.com/apply-rom-patches?guide=apply).

<!-- START doctoc -->
## Table of contents

- [Was du brauchst](#was-du-brauchst)
- [ROM in vier Schritten patchen](#rom-in-vier-schritten-patchen)
- [Was jedes Format prüft](#was-jedes-format-pr%C3%BCft)
- [Mehrere Patches in Reihenfolge anwenden](#mehrere-patches-in-reihenfolge-anwenden)
- [Ausgabe wählen](#ausgabe-w%C3%A4hlen)
- [Wenn die ROM nicht passt](#wenn-die-rom-nicht-passt)
- [Ergebnis testen](#ergebnis-testen)

<!-- END doctoc -->

## Was du brauchst

- **Den Patch**, etwa eine `.bps`-, `.ips`-, `.ups`- oder `.xdelta`-Datei (oder ein anderes [unterstütztes Format](../../reference/formats.md#patch-formats) auf Englisch). Er enthält nur die Änderungen, sodass ein Emulator ihn allein nicht starten kann. Du kannst ihn gezippt lassen.
- **Deine eigene Kopie genau der Version, die der Autor nennt**, mit derselben Region und Revision.

Lies vor dem Start die Notizen des Autors. Achte auf eine Prüfsumme (den digitalen Fingerabdruck der Datei), darauf, ob die ROM einen Header braucht (zusätzliche 512 Bytes bei manchen Modul-Dumps), und auf die Reihenfolge, falls es mehrere Patches gibt. Vergleiche die Prüfsumme, nicht den Dateinamen. [Wie Patchen funktioniert](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (auf Englisch) erklärt warum.

Wenn das Spiel für GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, NES, Nintendo DS oder PlayStation 1 ist, lies die Anleitung für deine Konsole (alle auf Englisch): [GameCube und Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [NES](../../how-to/patch-nes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) oder [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Ein verschlüsselter 3DS-Dump und ein entschlüsselter sind verschiedene Dateien: Ein Patch für den einen funktioniert nicht mit dem anderen.

## ROM in vier Schritten patchen

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches) und lege beide Dateien unter **Eingaben** ab, oder wähle **Dateien hinzufügen**. Ein Ordner, ZIP, 7z oder RAR funktioniert ebenfalls. Falls gefragt, wähle die Datei, die der Autor genannt hat.
2. Warte auf **Eigenschaften** auf der Patch-Karte:
   - **Ein Häkchen:** Wähle das Häkchen aus, um zu sehen, was übereinstimmt. Wenn dort „Die Eingabe entspricht dem, was dieser Patch erzeugt.“ steht, macht der Patch die Änderung rückgängig – starte zum Patchen mit der sauberen Original-ROM.
   - **Bereit, nicht geprüft:** Dieser Patch kann die ROM nicht selbst prüfen. [Vergleiche die Prüfsumme des Autors](../../how-to/checksum-roms-browser.md) (auf Englisch) selbst.
   - **Dieser Patch braucht eine andere ROM:** [Behebe zuerst den Prüfsummenfehler](fix-checksum-errors.md).
3. Wähle **Anwenden und herunterladen**. Du erhältst eine neue Datei, und deine Original-ROM bleibt unverändert.
4. Wenn **Spielen** verfügbar ist, wähle es aus, um [das Ergebnis zu testen](test-roms-in-browser.md#gespielte-roms-testen).

Behalte deine saubere Original-ROM. Du brauchst sie für die nächste Version des Patches.

## Was jedes Format prüft

| Format | Prüfung der Original-ROM |
| --- | --- |
| BPS und UPS | Der Patch speichert die CRC32 der richtigen ROM, und Anwenden vergleicht sie für dich |
| xdelta und VCDIFF | Hängt davon ab, wie der Patch erstellt wurde; vergleiche zusätzlich die vom Autor veröffentlichte Prüfsumme |
| IPS und IPS32 | Keine; vergleiche die vom Autor veröffentlichte Prüfsumme mit [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) |
| PPF | Größe oder Beispielblock je nach Version; siehe die [PPF-Anleitung](../../how-to/apply-ppf-patch-browser.md) (auf Englisch) zum Online-PPF-Patcher |

Bei IPS kann das Anwenden fehlerfrei enden, auch wenn die ROM falsch ist.

## Mehrere Patches in Reihenfolge anwenden

Patches laufen von oben nach unten. Lege unter **Angewendet auf** bei jedem Patch fest, was er ändert:

- Belasse **Automatisch**, damit ROM Weaver erkennt, welche Datei jeder Patch erwartet.
- Wähle **Original-ROM** für die saubere Quelldatei.
- Wähle **Ergebnis des vorherigen Patches** für das vorherige Ergebnis.

Sobald die Prüfungen durchgelaufen sind, zeigt **Automatisch** an, was erkannt wurde, etwa **Original-ROM (erkannt)**.

Ziehe einen nummerierten Griff, um die Reihenfolge zu ändern; mit der Tastatur kannst du ihn fokussieren und den angesagten Hinweisen folgen. Schalte optionale Patches nur in getesteten Kombinationen **Ein** oder **Aus**. Das Auslassen einer benötigten Basis kann abhängige Patches unbrauchbar machen.

Prüfe **Eigenschaften** nach Änderungen an Reihenfolge, Eingaben oder Schaltern erneut. Eingabeprüfungen zeigen, was ein Patch vor dem Ausführen erwartet. Eingebaute Ausgabeprüfungen zeigen, was ein einzelner Patch allein erzeugt – nicht unbedingt das Endergebnis, wenn mehrere Patches zusammen laufen.

## Ausgabe wählen

1. Gib unter **Anwenden** den Dateinamen ohne Endung ein; das gewählte Format fügt die Endung hinzu.
2. Behalte das Format der ROM bei (etwa **.gba** oder ein kleineres Disc-Format wie **.chd**), oder wähle rohe Disc-Dateien (**.bin/.cue**, **.gdi**, **.iso** oder **Keine** bei einer unbekannten CD-CHD) bzw. ein Archiv (**.zip** oder **.7z**).
3. Öffne **Optionen** für Komprimierungseinstellungen, **Ausgabe-Header**, **BIN nach Track aufteilen** bei Multi-Track-Discs oder **Emulator nach dem Anwenden öffnen**.
4. Wähle **Anwenden und herunterladen**.

## Wenn die ROM nicht passt

Anwenden zeigt **Dieser Patch braucht eine andere ROM** und stoppt. Wähle **Andere ROM wählen** und füge die vom Patch genannte Version hinzu. Die häufigsten Ursachen sind:

- eine andere Region oder Revision als beim Autor;
- eine ROM, die bereits einen anderen Patch enthält;
- ein überflüssiger oder fehlender Kopier-Header bei einer Super-Nintendo-ROM;
- Patches in der falschen Reihenfolge.

**Trotzdem patchen** umgeht die Prüfung nach einer Bestätigung. Das Spiel startet möglicherweise nicht oder fällt später aus. **Nur ROMs mit passender Prüfsumme patchen** unter **Einstellungen** ist standardmäßig aktiv; wenn du es deaktivierst, patcht ROM Weaver ohne anzuhalten.

Wenn die Karte **Patch-Datei ist beschädigt** zeigt, lade den Patch erneut herunter, öffne das Menü **Patch-Aktionen** auf der Karte und wähle **Patch ersetzen**.

[Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) geht jede Ursache der Reihe nach durch.

## Ergebnis testen

Wähle **Spielen**, um die gepatchte ROM im Browser zu testen, oder öffne sie in deinem Emulator. Teste die Teile, die der Patch ändert: Das Erreichen des Titelschirms beweist nicht, dass alles funktioniert.

Die [vollständige Anleitung](../../how-to/apply-rom-patches.md) (auf Englisch) behandelt Cheats, Dreamcast-DCP-Patches, MSU-1-Audio, Weaves und das Erstellen eines kombinierten Patches. Die einzelnen Formate findest du in [BPS-Patch anwenden](apply-bps-patch-browser.md), [IPS-Patch anwenden](apply-ips-patch-browser.md) und [xdelta-Patch anwenden](apply-xdelta-patch-browser.md).
