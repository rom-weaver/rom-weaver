# IPS-Patch auf eine ROM anwenden

Wende einen IPS-Patch auf der [Anwenden](https://rom-weaver.com/apply-rom-patches)-Seite von rom-weaver online auf eine ROM an. Dateien bleiben auf deinem Gerät.

Ein IPS-Patch kann nicht erkennen, welche ROM er erwartet; prüfe die ROM daher zuerst.

<!-- START doctoc -->
## Table of contents

- [Was du brauchst](#was-du-brauchst)
- [IPS-Patch anwenden](#ips-patch-anwenden)
- [ROM selbst prüfen](#rom-selbst-pr%C3%BCfen)
- [Header und IPS-Patches](#header-und-ips-patches)
- [IPS32 und große ROMs](#ips32-und-gro%C3%9Fe-roms)
- [Mit Übungsdateien testen](#mit-%C3%BCbungsdateien-testen)
- [Gepatchte ROM testen](#gepatchte-rom-testen)
- [Verwandte Themen](#verwandte-themen)

<!-- END doctoc -->

## Was du brauchst

- Den `.ips`- oder `.ips32`-Patch. Er enthält nur die Änderungen, nicht das Spiel.
- Deine eigene Kopie der ROM, die der Patch-Autor nennt.
- Die Notizen des Autors: Region, Revision, ob die ROM einen zusätzlichen 512-Byte-Kopier-Header braucht, und eine Prüfsumme (einen Datei-Fingerabdruck), wenn er eine angibt.

Ein ZIP- oder 7z-Archiv, das eine der Dateien enthält, funktioniert direkt.

## IPS-Patch anwenden

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches).
2. Lege die ROM und die `.ips`-Datei unter **Eingaben** ab oder wähle **Dateien hinzufügen**.
3. Warte, bis **Prüfsummen werden berechnet** abgeschlossen ist.
4. [Prüfe die ROM selbst](#rom-selbst-pr%C3%BCfen). Die Zeile **Eigenschaften** auf der Patch-Karte zeigt bei jeder ROM **Bereit, nicht geprüft**, weil der Patch keine Prüfsumme zum Vergleichen enthält. In der Ansicht **Einfach** wird außerdem **IPS** angezeigt.
5. Wähle **Anwenden und herunterladen** und speichere die gepatchte ROM.

Der Download ist nach ROM und Patch benannt, etwa `game [hack].sfc`. Deine Original-ROM bleibt unverändert. [Ausgabe wählen und anwenden](apply-rom-patches.md#ausgabe-w%C3%A4hlen) behandelt Dateinamen, ZIP- oder 7z-Ausgabe und weitere Optionen.

## ROM selbst prüfen

Ein IPS-Patch speichert weder eine Prüfsumme der ROM noch des Ergebnisses oder seiner selbst. Anwenden patcht eine falsche ROM ohne Warnung. Ein abgeschlossener Download beweist nicht, dass die ROM die richtige war.

Wenn der Autor eine CRC32-, MD5- oder SHA-1-Prüfsumme angibt, lass Anwenden sie vergleichen:

1. Öffne **Eigenschaften** auf der Patch-Karte.
2. Öffne neben **Eingabe: Original-ROM (erkannt)** (oder **Eingabe: Automatische Erkennung**) den Eintrag **Hinzufügen** und wähle den Prüfsummentyp.
3. Füge den Wert des Autors ein und drücke die Eingabetaste.

Die richtige ROM zeigt **Passt zur ROM**. Eine falsche ROM zeigt **Dieser Patch braucht eine andere ROM** und blockiert **Anwenden und herunterladen**. [Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) listet die Ursachen auf; eine neue ROM, die du unter **Eingaben** ablegst, ersetzt die falsche.

Wenn der Autor keine Prüfsumme angibt, gleiche Region und Revision anhand seiner Notizen ab. [Teste das Ergebnis](#gepatchte-rom-testen) dann, bevor du dich darauf verlässt.

## Header und IPS-Patches

Manche Kartuschen-Dumps beginnen mit einem Kopier-Header (zusätzlichen 512 Bytes von alten Sicherungsgeräten). Er verschiebt jede Position, in die ein IPS-Patch schreibt.

rom-weaver liest den Patch auf Hinweise darauf, welches Format er erwartet. Ein Hinweis ist kein Beweis. Behalte die automatische Wahl unter **ROM-Header** bei, sofern der Autor nichts anderes sagt; [Unterschiede beim Cartridge-Header](fix-checksum-errors.md#unterschiede-beim-cartridge-header) behandelt die Steuerelemente.

## IPS32 und große ROMs

Ein IPS-Patch kann keine Änderung ab oder jenseits von 16 MiB beginnen. Patches für größere Dateien nutzen IPS32 mit der Endung `.ips32`. Die Schritte oben gelten für beide.

## Mit Übungsdateien testen

1. Speichere [hello-world.nes](https://rom-weaver.com/hello-world.nes), eine kleine Homebrew-ROM, und [hello-to-rom.ips](../../samples/practice-patches/hello-to-rom.ips), einen 18 Bytes kleinen Patch.
2. Füge beide zu [Anwenden](https://rom-weaver.com/apply-rom-patches) hinzu.
3. Öffne **Eigenschaften** auf der Patch-Karte. Öffne neben **Eingabe: Original-ROM (erkannt)** (oder **Eingabe: Automatische Erkennung**) den Eintrag **Hinzufügen**, wähle **CRC32** und füge `3e30b9b3` ein. Der IPS-Patch kann die ROM nicht selbst prüfen, so übernimmt Anwenden die Prüfung für dich.
4. Wähle **Anwenden und herunterladen**.

Die Meldung des Spiels ändert sich von `HELLO WORLD` zu `ROM WORLD`. Die gepatchte ROM ist weiterhin 24.592 Bytes groß. Um sie in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) zu prüfen, füge `888a122bc19f2146fb459420f99166b3649a7029` in **Mit einer erwarteten Prüfsumme vergleichen** ein.

## Gepatchte ROM testen

Wenn Anwenden fertig ist, wähle **Spielen**, um das Ergebnis im Browser zu spielen. [Ein Anwenden-Ergebnis testen](test-roms-in-browser.md#gespielte-roms-testen) erklärt, was dieser Test beweist und was nicht.

## Verwandte Themen

- [Mehrere Patches in Reihenfolge anwenden](apply-rom-patches.md#mehrere-patches-in-reihenfolge-anwenden): Hacks mit mehreren Patches.
- [IPS in BPS umwandeln](../../how-to/convert-patch-format-browser.md) (auf Englisch): füge Prüfsummen zu einem Patch hinzu, den du veröffentlichst.
- [Einen ROM-Patch erstellen](../../how-to/create-rom-patches.md) (auf Englisch): veröffentliche deinen eigenen IPS-Patch.
- [IPS und andere Formate im Vergleich](../../explanation/patch-formats.md#ips-and-ips32) (auf Englisch): warum IPS keine Prüfungen hat.
- [Patches mit der CLI anwenden](../../how-to/cli-apply.md) (auf Englisch): dieselbe Arbeit im Terminal.
- Andere Formate: [BPS](apply-bps-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (auf Englisch) und [xdelta](apply-xdelta-patch-browser.md). Für weitere Formate siehe [ROMs patchen](apply-rom-patches.md).
