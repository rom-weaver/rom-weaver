# ISO in RVZ umwandeln

Komprimiere ein GameCube- oder Wii-Disc-Image lokal im Browser zu RVZ. Dein Spiel bleibt auf deinem Gerät – ohne Uploads und ohne Konto.

<!-- START doctoc -->
## Table of contents

- [ISO hinzufügen](#iso-hinzuf%C3%BCgen)
- [RVZ erstellen](#rvz-erstellen)
- [Mit einer Übungsdisc testen](#mit-einer-%C3%BCbungsdisc-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis prüfen](#ergebnis-pr%C3%BCfen)

<!-- END doctoc -->

## ISO hinzufügen

Um direkt hier zu starten, wähle **ISO-Datei wählen** auf dieser Seite oder lege deine Datei hier ab.

1. Oder öffne [Komprimieren](https://rom-weaver.com/compress-files) und füge eine GameCube- oder Wii-Datei `.iso`, `.gcm` oder `.wbfs` unter **Eingaben** hinzu.
2. Entferne alle weiteren Dateien, damit nur diese eine Disc unter **Eingaben** liegt.

Verwende ein echtes GameCube- oder Wii-Disc-Image. Die Datei einer anderen Konsole in `.iso` umzubenennen macht daraus keine RVZ.

Komprimieren nimmt eine einzelne, ungeteilte `.wbfs`-Datei. Wenn dein Spiel für ein FAT32-Laufwerk in `.wbfs`, `.wbf1` und weitere Teile aufgeteilt ist, [extrahiere es zuerst zu ISO](../../how-to/convert-wbfs-to-iso-browser.md#extract-the-iso) (auf Englisch).

Wenn deine Disc in einer `.zip`-, `.7z`- oder `.wbfs`-Datei liegt, füge diese Datei zu Komprimieren hinzu, wähle den Disc-Eintrag und wähle **1 Datei hinzufügen**.

## RVZ erstellen

1. Wähle in **Ausgabe** den Eintrag `.rvz` im Formatmenü.
2. Behalte den Ausgabedateinamen bei oder gib einen neuen Namen ohne Endung ein.
3. Behalte die Standardeinstellungen unter **Optionen** bei (empfohlen für die meisten Nutzer) oder öffne **Optionen**, um Komprimierungsstufe oder Blockgröße anzupassen.
4. Wähle **Komprimieren und herunterladen** und warte, bis der Browser fertig ist.
5. Deine `.rvz`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Erneut herunterladen** (oder die Download-Schaltfläche mit dem Dateinamen).

Wenn `.rvz` in **Ausgabe** fehlt, stelle sicher, dass **Eingaben** nur eine GameCube- oder Wii-Disc enthält. Mehrere Dateien bieten stattdessen Archivformate (`.zip` oder `.7z`) an. Eine `.iso` einer anderen Konsole, etwa einer PS2-DVD oder PC-Disc, bietet kein `.rvz`.

Lass diesen Tab offen, bis Komprimierung und Download abgeschlossen sind. Um früher abzubrechen, wähle die Abbrechen-Schaltfläche in der Fortschrittsleiste.

## Mit einer Übungsdisc testen

[Extrahiere](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz), um `practice-disc.iso` (`1.048.576` Bytes) zu erhalten. Dies ist eine kleine Testdatei und kein spielbares Spiel; sie startet in keinem Emulator.

Füge `practice-disc.iso` zu Komprimieren hinzu und wähle `.rvz`. Extrahiere deine neue `.rvz` wieder zu ISO und prüfe ihre SHA-1-Prüfsumme (digitaler Fingerabdruck). Sie lautet beide Male `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`, weil RVZ verlustfrei ist.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| `.rvz` fehlt in **Ausgabe** | Behalte eine `.iso`, `.gcm` oder einzelne `.wbfs` in **Eingaben**. Es muss innen eine GameCube- oder Wii-Disc sein, egal was ihr Dateiname sagt. |
| Die Disc stammt von einer anderen Konsole | Nutze [CHD](convert-to-chd-browser.md) für ein CD- oder DVD-Image. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (auf Englisch). |

## Ergebnis prüfen

Öffne die `.rvz`-Datei in Dolphin oder einem anderen Emulator, der RVZ unterstützt. Behalte deine ursprüngliche ISO, bis du die neue Datei getestet hast.

Um sicherzugehen, dass sich keine Spieldaten geändert haben, [entpacke die RVZ wieder zu ISO](convert-rvz-to-iso-browser.md). Vergleiche die Prüfsumme dieser ISO mit deiner Original-ISO in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum).

Lass auf deinem Gerät genug freien Platz für die ISO und die komprimierte Ausgabe. Die endgültige Dateigröße hängt vom Spiel und den Einstellungen ab. (Falls du **Blockgröße** unter **Optionen** anpasst: Standard sind `131072` Bytes, zulässig sind Zweierpotenzen von `32768` bis `1073741824` Bytes, etwa `65536` oder `1048576`.)

Um zuerst einen Mod oder eine Übersetzung anzuwenden, [patche die GameCube- oder Wii-Disc](../../how-to/patch-gamecube-wii-games-browser.md) (auf Englisch) und speichere sie als `.rvz`.

[Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht RVZ mit CHD und Z3DS. Für andere Discs nutze den [CHD-Konverter](convert-to-chd-browser.md), auch für [BIN/CUE in CHD umwandeln](convert-to-chd-browser.md#bincue-disc-in-chd-umwandeln).
