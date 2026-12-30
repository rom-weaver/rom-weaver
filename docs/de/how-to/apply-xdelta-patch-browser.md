# xdelta-Patch auf ROM oder Disc anwenden

Wende einen xdelta-Patch mit der [Anwenden](https://rom-weaver.com/apply-rom-patches)-Seite von rom-weaver online auf eine ROM oder ein Disc-Image an. Kein Upload, kein xdelta nötig.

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
- Die Notizen des Autors: Region, Revision, Image-Layout und eine Prüfsumme, wenn er eine angibt.

## xdelta-Patch anwenden

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches).
2. Lege die ROM oder das Disc-Image und den Patch unter **Eingaben** ab oder wähle **Dateien hinzufügen**.
3. Warte, bis **Prüfsummen werden berechnet** abgeschlossen ist. Falls gefragt, wähle den Eintrag, den der Autor nennt.
4. [Prüfe die Quelldatei](#quelldatei-pr%C3%BCfen). Die Zeile **Prüfungen** auf der Patch-Karte zeigt einen Prüfungskreis oder **Bereit, nicht geprüft**. In der Ansicht **Einfach** wird außerdem **XDELTA** oder **VCDIFF** angezeigt.
5. Wähle **Anwenden und herunterladen** und speichere das Ergebnis.

Der Download ist nach Quelldatei und Patch benannt, etwa `game [hack].bin`. Deine Originaldatei bleibt unverändert.

## Quelldatei prüfen

Ein xdelta-Patch hat keine feste Prüfsumme für die erwartete Datei, sofern der Autor nicht die Armor-Option von xdelta3 genutzt hat. Was er erkennt, hängt davon ab, wie der Autor ihn erstellt hat.

- Ein Patch mit der Armor-Option speichert einen BLAKE3-Digest der Quelle. Eine falsche Quelle scheitert mit der Meldung `source file BLAKE3 mismatch`, und **Anwenden und herunterladen** ist blockiert.
- Ein Patch mit Fenster-Prüfsummen erkennt eine falsche Quelle. Die Karte zeigt **Dieser Patch braucht eine andere ROM** mit der Meldung `target window checksum mismatch`, und **Anwenden und herunterladen** ist blockiert.
- Ein Patch ohne beides wird stillschweigend auf eine falsche Quelle angewendet.

Bei Patches ohne Armor bedeutet **Bereit, nicht geprüft**, dass der Patch nur angewendet wird; vergleiche die Prüfsumme des Autors daher selbst. Füge sie als Eingabeprüfung auf der Patch-Karte hinzu, wie unter [ROM selbst prüfen](apply-ips-patch-browser.md#rom-selbst-pr%C3%BCfen). Eine falsche Datei scheitert dann an der Prüfung.

Nach einer fehlgeschlagenen Prüfung listet [Prüfsummenfehler einer ROM beheben](fix-checksum-errors.md) die Ursachen auf. Eine neue Datei, die du unter **Eingaben** ablegst, ersetzt die falsche.

## Mit Übungsdateien testen

1. Speichere [hello-world.nes](https://rom-weaver.com/hello-world.nes), eine kleine Homebrew-ROM, und [hello-to-rom.xdelta](../../samples/practice-patches/hello-to-rom.xdelta), einen 88 Bytes kleinen Patch.
2. Füge beide zu [Anwenden](https://rom-weaver.com/apply-rom-patches) hinzu.
3. Vergleiche die CRC32 der ROM-Karte mit `3e30b9b3`.
4. Wähle **Anwenden und herunterladen**.

Die Meldung des Spiels ändert sich von `HELLO WORLD` zu `ROM WORLD`. Die gepatchte ROM ist weiterhin 24592 Bytes groß. Ihr SHA-1 in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum) lautet `888a122bc19f2146fb459420f99166b3649a7029`.

## Disc-Image patchen

Für Dateien und Ausgabeformate einer Konsole siehe [GameCube oder Wii patchen](../../how-to/patch-gamecube-wii-games-browser.md) oder [PS2 patchen](../../how-to/patch-ps2-games-browser.md) (beide auf Englisch). Für ein 3DS-Kartuschen-Image siehe [3DS-ROM patchen](../../how-to/patch-3ds-roms-browser.md) (auf Englisch).

Ein Disc-Patch passt zu genau einem Image-Layout. Füge die Dateien hinzu, die der Autor nennt:

- eine `.iso` allein;
- eine BIN/CUE-Disc mit ihrer `.cue` und jedem `.bin`-Track;
- eine CHD, RVZ, ZIP oder 7z unverändert, weil Anwenden sie zuerst entpackt.

Eine Endung `.bin` oder `.iso` beweist das Layout nicht; vergleiche daher die Prüfsumme des Autors mit dem Image oder Track, nicht mit dem Archiv darum.

Die Ausgabe eines Disc-Images beginnt bei einem komprimierten Disc-Format wie **.chd**. [Ausgabe wählen und anwenden](apply-rom-patches.md) erklärt, wie du stattdessen rohe Dateien behältst. Große Discs brauchen freien Arbeitsspeicher und Speicherplatz; [Grenzen im Browser](../../explanation/local-first.md#what-this-costs-you) (auf Englisch) nennt die Einzelheiten.

## Verwandte Themen

- [Eine komprimierte CHD-Disc patchen](../../tutorials/patch-compressed-disc.md) (auf Englisch): mit einer bereitgestellten Disc üben.
- [Mehrere Patches in Reihenfolge anwenden](apply-rom-patches.md): Releases mit mehreren Patches.
- [Einen ROM-Patch erstellen](../../how-to/create-rom-patches.md) (auf Englisch): veröffentliche deinen eigenen xdelta-Patch.
- [xdelta und andere Formate im Vergleich](../../explanation/patch-formats.md#xdelta-and-vcdiff) (auf Englisch): was xdelta speichert.
- [Patches mit der CLI anwenden](../../how-to/cli-apply.md) (auf Englisch): dieselbe Arbeit im Terminal.
- Andere Formate: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md) und [UPS](../../how-to/apply-ups-patch-browser.md) (auf Englisch). Für weitere Formate siehe [ROMs patchen](apply-rom-patches.md).
