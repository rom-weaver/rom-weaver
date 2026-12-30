# ROMs patchen: BPS, IPS, UPS und xdelta

Wende eine Übersetzung, einen ROM-Hack oder einen anderen Patch im Browser an. Nutze diesen [Online-ROM-Patcher](https://rom-weaver.com/apply-rom-patches). Kostenlos, ohne Konto und ohne Uploads.

<!-- START doctoc -->
## Table of contents

- [ROM in vier Schritten patchen](#rom-in-vier-schritten-patchen)
- [Was du brauchst](#was-du-brauchst)
- [Was jedes Format prüft](#was-jedes-format-pr%C3%BCft)
- [Mehrere Patches in Reihenfolge anwenden](#mehrere-patches-in-reihenfolge-anwenden)
- [Ausgabe wählen](#ausgabe-w%C3%A4hlen)
- [Wenn die ROM nicht passt](#wenn-die-rom-nicht-passt)
- [Ergebnis testen](#ergebnis-testen)

<!-- END doctoc -->

## ROM in vier Schritten patchen

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches).
2. Lege die Original-ROM und den Patch unter **Eingaben** ab oder wähle **Dateien hinzufügen**.
3. Warte, bis **Prüfsummen werden berechnet** abgeschlossen ist, und öffne **Prüfungen** auf der Patch-Karte.
4. Wähle **Anwenden und herunterladen** und speichere die gepatchte ROM.

Deine Original-ROM bleibt unverändert. Eine Datei `.bps`, `.ips` oder `.ups` ist ein Patch, kein Spiel. Der Emulator öffnet nur die ROM, die durch das Anwenden entsteht.

Noch keine Dateien? Öffne die [geführte Übung](https://rom-weaver.com/apply-rom-patches?guide=apply) und drücke **Übungsdateien verwenden**, um eine Homebrew-ROM und zwei Patches zu laden.

## Was du brauchst

- **Original-ROM:** deine eigene Kopie des Spiels in genau der Version, die der Patch-Autor nennt.
- **Patch:** die Datei `.bps`, `.ips`, `.ups`, `.xdelta`, `.ppf` oder ein anderes [unterstütztes Format](../../reference/formats.md#patch-formats) (auf Englisch).

Ein ZIP, 7z oder RAR mit einer der beiden Dateien funktioniert ohne vorheriges Entpacken.

Wenn das Spiel für GameCube, Wii, PS2, 3DS, Game Boy Advance, Super Nintendo, Nintendo DS oder PlayStation 1 ist, lies die Anleitung für deine Konsole (alle auf Englisch): [GameCube und Wii](../../how-to/patch-gamecube-wii-games-browser.md), [PS2](../../how-to/patch-ps2-games-browser.md), [3DS](../../how-to/patch-3ds-roms-browser.md), [Game Boy Advance](../../how-to/patch-gba-roms-browser.md), [Super Nintendo](../../how-to/patch-snes-roms-browser.md), [Nintendo DS](../../how-to/patch-ds-roms-browser.md) oder [PlayStation 1](../../how-to/patch-ps1-games-browser.md). Ein verschlüsselter 3DS-Dump und ein entschlüsselter sind verschiedene Dateien: Ein Patch für den einen funktioniert nicht mit dem anderen.

Prüfe in den Notizen des Autors Region, Revision und Prüfsumme. Achte auch darauf, ob die ROM einen Header haben muss. Vergleiche die Prüfsumme, nicht den Dateinamen.

## Was jedes Format prüft

| Format | Prüfung der Original-ROM |
| --- | --- |
| BPS und UPS | Der Patch speichert die CRC32 der richtigen ROM, und Anwenden vergleicht sie für dich |
| xdelta und VCDIFF | Hängt davon ab, wie der Patch erstellt wurde; vergleiche zusätzlich die vom Autor veröffentlichte Prüfsumme |
| IPS und IPS32 | Keine; vergleiche die vom Autor veröffentlichte Prüfsumme mit [Prüfsumme berechnen](https://rom-weaver.com/file-checksum) |
| PPF | Größe oder Beispielblock je nach Version; siehe die [PPF-Anleitung](../../how-to/apply-ppf-patch-browser.md) (auf Englisch) zum Online-PPF-Patcher |

Bei IPS kann das Anwenden fehlerfrei enden, auch wenn die ROM falsch ist.

## Mehrere Patches in Reihenfolge anwenden

Patches werden von oben nach unten angewendet. Ziehe den nummerierten Griff, um die Reihenfolge zu ändern, und folge der Reihenfolge der Autoren. Schalte einen Patch aus, um ihn wegzulassen.

Öffne nach einer Reihenfolgeänderung **Prüfungen** erneut. Ein Patch kann für die Original-ROM oder für das Ergebnis des vorherigen Patches erstellt sein. Wähle das unter **Angewendet auf** für jeden Patch oder belasse **Automatisch**, damit rom-weaver es erkennt.

## Ausgabe wählen

1. Gib unter **Anwenden** den Dateinamen ohne Endung ein.
2. Behalte das Format der ROM bei, außer du brauchst **.zip**, **.7z** oder ein komprimiertes Disc-Format.
3. Wähle **Anwenden und herunterladen**.

## Wenn die ROM nicht passt

Die Karte zeigt **Dieser Patch braucht eine andere ROM**, und das Anwenden ist blockiert. Die häufigsten Ursachen sind:

- eine andere Region oder Revision als beim Autor;
- eine ROM, die bereits einen anderen Patch enthält;
- ein überflüssiger oder fehlender Kopier-Header bei einer Super-Nintendo-ROM;
- Patches in der falschen Reihenfolge.

Die Karte nennt, was der Patch **Benötigt** und was du **Hinzugefügt** hast. Wähle **Andere ROM wählen**, um sie zu ersetzen. **Trotzdem patchen** umgeht die Prüfung, repariert die ROM aber nicht: Das Spiel startet möglicherweise nicht oder fällt später aus. Die Einstellung **Nur ROMs mit passender Prüfsumme patchen** unter **Einstellungen** ist standardmäßig aktiv; wenn du sie deaktivierst, patcht rom-weaver ohne anzuhalten.

Wenn die Karte **Patch-Datei ist beschädigt** zeigt, lade den Patch erneut herunter.

[Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) geht jede Ursache der Reihe nach durch.

## Ergebnis testen

Wähle **Spielen**, um die gepatchte ROM im Browser zu testen, oder öffne sie in deinem Emulator. Teste die Teile, die der Patch ändert: Das Erreichen des Titelschirms beweist nicht, dass alles funktioniert.

Die [vollständige Anleitung](../../how-to/apply-rom-patches.md) (auf Englisch) behandelt Cheats, Dreamcast-Patches, MSU-1-Audio und das Erstellen eines kombinierten Patches. Die einzelnen Formate findest du in [BPS-Patch anwenden](apply-bps-patch-browser.md), [IPS-Patch anwenden](apply-ips-patch-browser.md) und [xdelta-Patch anwenden](apply-xdelta-patch-browser.md).
