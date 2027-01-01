# xdelta-Patch auf ROM oder Disc anwenden

Wende einen xdelta-Patch auf der [Anwenden](https://rom-weaver.com/apply-rom-patches)-Seite von rom-weaver online auf eine ROM oder ein Disc-Image an – ganz lokal.

Du musst xdelta nicht installieren. Dateien bleiben auf deinem Gerät.

<!-- START doctoc -->
## Table of contents

- [Was du brauchst](#was-du-brauchst)
- [xdelta-Patch anwenden](#xdelta-patch-anwenden)
- [Quelldatei prüfen](#quelldatei-pr%C3%BCfen)
- [Mit Übungsdateien testen](#mit-%C3%BCbungsdateien-testen)
- [Disc-Image patchen](#disc-image-patchen)
- [Verwandte Themen](#verwandte-themen)

<!-- END doctoc -->

## Was du brauchst

- Den Patch: eine Datei `.xdelta`, `.delta`, `.dat` oder `.vcdiff`. Er enthält nur die Änderungen, nicht das Spiel.
- Deine eigene Kopie der genauen ROM, des Disc-Images oder Tracks, die der Patch-Autor nennt.
- Die Notizen des Autors: Region, Revision, welches Disc-Format erwartet wird (etwa `.iso` oder `.bin`/`.cue`), und eine Prüfsumme (einen Datei-Fingerabdruck), wenn er eine angibt.

## xdelta-Patch anwenden

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches).
2. Lege die ROM oder das Disc-Image und den Patch unter **Eingaben** ab oder wähle **Dateien hinzufügen**.
3. Warte, bis **Prüfsummen werden berechnet** abgeschlossen ist. Falls gefragt, wähle den Eintrag, den der Autor nennt.
4. [Prüfe die Quelldatei](#quelldatei-pr%C3%BCfen). Die Zeile **Eigenschaften** auf der Patch-Karte zeigt ein Häkchen oder **Bereit, nicht geprüft**. In der Ansicht **Einfach** wird außerdem **XDELTA** oder **VCDIFF** angezeigt.
5. Wähle **Anwenden und herunterladen** und speichere das Ergebnis.

Der Download ist nach Quelldatei und Patch benannt, etwa `game [hack].bin`. Deine Originaldatei bleibt unverändert.

## Quelldatei prüfen

Manche xdelta-Patches speichern einen eingebauten Datei-Fingerabdruck (Armor genannt) oder Prüfsummen pro Datenblock (Fenster-Prüfsummen genannt), um eine falsche Quelldatei zu erkennen. Andere werden ohne Prüfung angewendet. Was Anwenden erkennt, hängt davon ab, wie der Autor den Patch erstellt hat.

- Ein Patch mit Armor speichert eine BLAKE3-Prüfsumme der Quelldatei. Eine falsche Quelle scheitert mit der Meldung `input checksum mismatch for blake3...`, und **Anwenden und herunterladen** ist blockiert.
- Ein Patch mit Fenster-Prüfsummen prüft jeden Datenblock während des Vorgangs. Eine falsche Quelle zeigt **Dieser Patch braucht eine andere ROM** mit der Meldung `output checksum mismatch for adler32 at offset ...`, und **Anwenden und herunterladen** ist blockiert.
- Ein Patch ohne beides wird ohne Warnung auf eine falsche Quelle angewendet.

Bei Patches ohne Armor bedeutet **Bereit, nicht geprüft**, dass der Patch einfach angewendet wird, ohne die Quelle vorher zu prüfen. Füge die Prüfsumme des Autors als Eingabeprüfung auf der Patch-Karte hinzu, wie unter [ROM selbst prüfen](apply-ips-patch-browser.md#rom-selbst-pr%C3%BCfen). Eine falsche Datei scheitert dann an der Prüfung.

Nach einer fehlgeschlagenen Prüfung listet [Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) die Ursachen auf. Eine neue Datei, die du unter **Eingaben** ablegst, ersetzt die falsche.

## Mit Übungsdateien testen

1. Speichere [hello-world.nes](https://rom-weaver.com/hello-world.nes), eine kleine Homebrew-ROM, und [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), einen 88 Bytes kleinen Patch.
2. Füge beide zu [Anwenden](https://rom-weaver.com/apply-rom-patches) hinzu.
3. Öffne **Eigenschaften** auf der Patch-Karte. Öffne neben **Eingabe: Original-ROM (erkannt)** (oder **Eingabe: Automatische Erkennung**) den Eintrag **Hinzufügen**, wähle **CRC32** und füge `3e30b9b3` ein. So prüft Anwenden die Quell-ROM für dich.
4. Wähle **Anwenden und herunterladen**.

Die Meldung des Spiels ändert sich von `HELLO WORLD` zu `ROM WORLD`. Die gepatchte ROM ist weiterhin 24.592 Bytes groß. Um sie in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) zu prüfen, füge `888a122bc19f2146fb459420f99166b3649a7029` in **Mit einer erwarteten Prüfsumme vergleichen** ein.

## Disc-Image patchen

Für Dateien und Ausgabeformate einer Konsole siehe [GameCube oder Wii patchen](../../how-to/patch-gamecube-wii-games-browser.md) oder [PS2 patchen](../../how-to/patch-ps2-games-browser.md) (beide auf Englisch). Für ein 3DS-Kartuschen-Image siehe [3DS-ROM patchen](../../how-to/patch-3ds-roms-browser.md) (auf Englisch).

Ein Disc-Patch erwartet genau ein Disc-Format. Füge die Dateien hinzu, die der Autor nennt:

- eine `.iso` allein;
- eine BIN/CUE-Disc mit ihrer `.cue` und jedem `.bin`-Track;
- eine CHD, RVZ, ZIP oder 7z unverändert, weil Anwenden sie zuerst entpackt.

Eine Endung `.bin` oder `.iso` allein garantiert nicht das richtige Disc-Format. Vergleiche die Prüfsumme des Autors mit dem Disc-Image oder Track darin, nicht mit dem Archiv darum.

Die Ausgabe eines Disc-Images beginnt bei einem komprimierten Disc-Format wie **.chd**. [Ausgabe wählen und anwenden](apply-rom-patches.md#ausgabe-w%C3%A4hlen) erklärt, wie du stattdessen rohe Dateien behältst. Große Discs brauchen freien Arbeitsspeicher und Speicherplatz; [Grenzen im Browser](../../explanation/local-first.md#what-this-costs-you) (auf Englisch) nennt die Einzelheiten.

## Verwandte Themen

- [Eine komprimierte CHD-Disc patchen](../../tutorials/patch-compressed-disc.md) (auf Englisch): mit einer bereitgestellten Disc üben.
- [Mehrere Patches in Reihenfolge anwenden](apply-rom-patches.md#mehrere-patches-in-reihenfolge-anwenden): Releases mit mehreren Patches.
- [Einen ROM-Patch erstellen](../../how-to/create-rom-patches.md) (auf Englisch): veröffentliche deinen eigenen xdelta-Patch.
- [xdelta und andere Formate im Vergleich](../../explanation/patch-formats.md#xdelta-and-vcdiff) (auf Englisch): was xdelta speichert.
- [Patches mit der CLI anwenden](../../how-to/cli-apply.md) (auf Englisch): dieselbe Arbeit im Terminal.
- Andere Formate: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md) und [UPS](../../how-to/apply-ups-patch-browser.md) (auf Englisch). Für weitere Formate siehe [ROMs patchen](apply-rom-patches.md).
