# BPS-Patch auf eine ROM anwenden

Wende einen BPS-Patch mit der [Anwenden](https://rom-weaver.com/apply-rom-patches)-Seite von ROM Weaver auf eine ROM an. Die App prüft, ob deine ROM die erwartete ist. Dateien bleiben auf deinem Gerät.

<!-- START doctoc -->
## Table of contents

- [Was du brauchst](#was-du-brauchst)
- [BPS-Patch anwenden](#bps-patch-anwenden)
- [Was ein BPS-Patch prüft](#was-ein-bps-patch-pr%C3%BCft)
- [Wenn die Prüfungen fehlschlagen](#wenn-die-pr%C3%BCfungen-fehlschlagen)
- [Mit Übungsdateien testen](#mit-%C3%BCbungsdateien-testen)
- [Gepatchte ROM testen](#gepatchte-rom-testen)
- [Verwandte Themen](#verwandte-themen)

<!-- END doctoc -->

## Was du brauchst

- Den `.bps`-Patch. Er enthält nur die Änderungen, nicht das Spiel.
- Deine eigene Kopie der ROM, die der Patch-Autor nennt, mit derselben Region und Revision.

Ein ZIP- oder 7z-Archiv, das eine der Dateien enthält, funktioniert direkt.

## BPS-Patch anwenden

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches).
2. Lege die ROM und die `.bps`-Datei unter **Eingaben** ab oder wähle **Dateien hinzufügen**.
3. Warte, bis **Prüfsummen werden berechnet** abgeschlossen ist.
4. Lies die Zeile **Eigenschaften** auf der Patch-Karte. Sie sollte ein Häkchen zeigen. In der Ansicht **Einfach** wird außerdem **BPS** angezeigt.
5. Wähle **Anwenden und herunterladen** und speichere die gepatchte ROM.

Der Download ist nach ROM und Patch benannt, etwa `game [hack].sfc`. Deine Original-ROM bleibt unverändert. [Ausgabe wählen und anwenden](apply-rom-patches.md#ausgabe-w%C3%A4hlen) behandelt Dateinamen, ZIP- oder 7z-Ausgabe und weitere Optionen.

## Was ein BPS-Patch prüft

Ein BPS-Patch speichert drei CRC32-Prüfsummen (kurze digitale Fingerabdrücke der Dateien), und Anwenden vergleicht jede einzelne für dich.

| Gespeicherte Prüfsumme | Was eine Übereinstimmung beweist |
| --- | --- |
| Patch-Datei | Die `.bps`-Datei ist vollständig und unbeschädigt |
| Quell-ROM mit ihrer Größe | Deine ROM ist die ROM, die der Autor gepatcht hat |
| Gepatchte ROM mit ihrer Größe | Das Ergebnis ist das Ergebnis, das der Autor erstellt hat |

Öffne **Eigenschaften** auf der Patch-Karte, um die Werte zu sehen. **Eingabe** listet die Werte der Quell-ROM, **Patch-Ergebnis** die der gepatchten ROM. Das Häkchen bedeutet, dass deine ROM zu den Eingabewerten passt.

Anwenden vergleicht zuletzt die gepatchte ROM und stoppt mit einem Fehler, wenn sie abweicht.

## Wenn die Prüfungen fehlschlagen

Mit der falschen ROM zeigt die Patch-Karte **Dieser Patch braucht eine andere ROM**. Sie nennt die ROM, die der Patch braucht, und die, die du hinzugefügt hast. **Anwenden und herunterladen** bleibt blockiert. Um die Werte selbst zu vergleichen, öffne **Eigenschaften** auf der ROM-Karte: **Berechnet** ist deine ROM und **Erwartet** ist das, was der Patch verlangt.

Die üblichen Ursachen sind die falsche Region oder Revision oder eine Kopie, die bereits gepatcht ist. Wähle **Andere ROM wählen** und die richtige ROM aus; sie ersetzt die falsche. [Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) behandelt jede Ursache der Reihe nach.

**Trotzdem patchen** umgeht die Prüfung. Es repariert die ROM nicht, daher funktioniert das Ergebnis möglicherweise nicht. Schalte **Immer trotzdem patchen, bei jedem Patch. Du kannst das in den Einstellungen ändern.** ein, bevor du bestätigst, um die Prüfung für jeden Patch zu überspringen. Um wieder zu prüfen, aktiviere **Nur ROMs mit passender Prüfsumme patchen** in den **Einstellungen**.

Wenn die Karte **Patch-Datei ist beschädigt** zeigt, lade den Patch erneut herunter. Öffne dann das Menü **Patch-Aktionen** auf der Karte und wähle **Patch ersetzen**. Anwenden kann die ROM nicht mit einem beschädigten Patch prüfen.

## Mit Übungsdateien testen

1. Speichere [hello-world.nes](https://rom-weaver.com/hello-world.nes), eine kleine Homebrew-ROM, und [hello-to-rom.bps](../../samples/practice-patches/hello-to-rom.bps), einen 34 Bytes kleinen Patch.
2. Füge beide zu [Anwenden](https://rom-weaver.com/apply-rom-patches) hinzu.
3. Lies die Zeile **Eigenschaften**. Sie zeigt ein Häkchen: Der Patch erwartet CRC32 `3e30b9b3`, und die ROM hat ihn.
4. Wähle **Anwenden und herunterladen**.

Die Meldung des Spiels ändert sich von `HELLO WORLD` zu `ROM WORLD`. Die gepatchte ROM ist weiterhin 24.592 Bytes groß. Um sie in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) zu prüfen, füge `888a122bc19f2146fb459420f99166b3649a7029` in **Mit einer erwarteten Prüfsumme vergleichen** ein.

## Gepatchte ROM testen

Wenn Anwenden fertig ist, wähle **Spielen**, um das Ergebnis im Browser zu spielen. [Ein Anwenden-Ergebnis testen](test-roms-in-browser.md#gespielte-roms-testen) erklärt, was dieser Test beweist und was nicht.

## Verwandte Themen

- [Mehrere Patches in Reihenfolge anwenden](apply-rom-patches.md#mehrere-patches-in-reihenfolge-anwenden): Hacks mit mehreren Patches.
- [BPS in IPS umwandeln](../../how-to/convert-patch-format-browser.md) (auf Englisch): wenn ein anderes Werkzeug ein anderes Format braucht.
- [Einen ROM-Patch erstellen](../../how-to/create-rom-patches.md) (auf Englisch): veröffentliche deinen eigenen BPS-Patch.
- [BPS und andere Formate im Vergleich](../../explanation/patch-formats.md#bps) (auf Englisch): warum BPS Prüfsummen enthält.
- [Patches mit der CLI anwenden](../../how-to/cli-apply.md) (auf Englisch): dieselbe Arbeit im Terminal.
- Andere Formate: [IPS](apply-ips-patch-browser.md), [UPS](../../how-to/apply-ups-patch-browser.md) (auf Englisch) und [xdelta](apply-xdelta-patch-browser.md). Für weitere Formate siehe [ROMs patchen](apply-rom-patches.md).
