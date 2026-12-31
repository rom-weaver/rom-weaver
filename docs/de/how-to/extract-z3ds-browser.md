# Z3DS oder ZCCI in CCI umwandeln

Entpacke komprimierte 3DS-Dateien im Browser wieder zu normalen Dateien oder [wandle eine entschlüsselte `.cia` in `.cci` um](convert-cia-to-cci-browser.md).

Unterstützt werden `.z3ds`, `.zcci`, `.zcxi`, `.zcia` und `.z3dsx`; deine Dateien bleiben auf deinem Gerät. Tipp: Bei Kartuschenspielen haben `.3ds` und `.cci` dasselbe Format; du kannst also die eine Dateiendung in die andere umbenennen.

<!-- START doctoc -->
## Table of contents

- [Nintendo-3DS-Datei entpacken](#nintendo-3ds-datei-entpacken)
- [Mit einer Übungskartusche testen](#mit-einer-%C3%BCbungskartusche-testen)
- [Extrahierten Dateinamen prüfen](#extrahierten-dateinamen-pr%C3%BCfen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis und Speicher prüfen](#ergebnis-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## Nintendo-3DS-Datei entpacken

1. Öffne [Extrahieren](https://rom-weaver.com/extract-files).
2. Füge eine Datei `.z3ds`, `.zcci`, `.zcxi`, `.zcia` oder `.z3dsx` unter **Archiv** hinzu. Du kannst auch **Z3DS-Datei wählen** auf dieser Seite nutzen oder die Datei hier ablegen, um Extrahieren damit zu öffnen.
3. Warte, bis die unkomprimierte Datei unter **Dateien** erscheint.
4. Lass diese Datei ausgewählt und wähle **1 Datei herunterladen**.
5. Speichere den Download, bevor du eine weitere komprimierte Datei hinzufügst.

Lass die Seite offen, bis Extraktion und Download abgeschlossen sind. Um die Extraktion zu stoppen, wähle die Abbrechen-Schaltfläche (**×**) in der Fortschrittsleiste.

Wenn deine komprimierte Datei in einem `.zip`- oder `.7z`-Archiv liegt, kannst du stattdessen dieses Archiv hinzufügen. Extrahieren öffnet auch unterstützte komprimierte Dateien, die es darin findet.

## Mit einer Übungskartusche testen

Speichere [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) und füge sie zu Extrahieren hinzu. Diese 484 Bytes große Datei ist ein kleines Test-Kartuschen-Image und kein echtes Spiel; ein Emulator kann sie nicht starten.

Extrahieren erstellt `practice-cartridge.cci` mit 1.048.576 Bytes. Ihre SHA-1-Prüfsumme (digitaler Fingerabdruck) in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) lautet `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Extrahierten Dateinamen prüfen

Verwende den Dateinamen, der unter **Dateien** angezeigt wird. Aus `.zcia` wird `.cia`, aus `.zcci` wird `.cci`, aus `.zcxi` wird `.cxi` und aus `.z3dsx` wird `.3dsx`.

Eine `.z3ds`-Datei ergibt `.cci`, wenn ihr Inhalt ein Kartuschen-Image ist, und endet nicht immer auf `.3ds`. Eine `.zcci` ist ein komprimiertes `.cci`-Kartuschen-Image; beim Entpacken erhältst du wieder `.cci`.

Die [Z3DS-Dateinamenreferenz](../../reference/formats.md#z3ds-filename-variants) (auf Englisch) zeigt die vollständige Liste. Das Umbenennen von `.zcia` in `.z3ds` wandelt ein CIA-Paket nicht in ein Kartuschen-Image um; dafür musst du [CIA in CCI umwandeln](convert-cia-to-cci-browser.md).

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei enthält innen keine Z3DS-Daten, egal was ihr Name sagt. Besorge die ursprüngliche komprimierte Datei erneut. |
| Die Extraktion bricht mit einem Fehler ab | Die Datei ist unvollständig oder beschädigt. Vergleiche Größe oder Prüfsumme mit der Quelle und kopiere oder lade sie erneut herunter. |
| Der Emulator lehnt die extrahierte Datei ab | Das Entpacken entfernt nur die Z3DS-Komprimierung. Wenn das Spiel verschlüsselt von einer 3DS ausgelesen wurde, ohne es vorher zu entschlüsseln, starten die meisten Emulatoren es weiterhin nicht. |

## Ergebnis und Speicher prüfen

Öffne die extrahierte Datei in einem kompatiblen Emulator oder Werkzeug. Das Entpacken entfernt nur die Z3DS-Komprimierung; es entschlüsselt keine verschlüsselte ROM und ändert ihr Spielformat nicht.

Wenn du die Prüfsumme der ursprünglichen unkomprimierten Datei hast, prüfe deinen Download in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) und füge den erwarteten Wert in **Mit einer erwarteten Prüfsumme vergleichen** ein.

Stelle sicher, dass Browser und Download-Ordner genug freien Speicher für die unkomprimierte Datei haben. Behalte die komprimierte Kopie, bis du den Download prüfst.

Für einen Patch musst du eine Datei nicht vorher entpacken. [Patche die 3DS-ROM](../../how-to/patch-3ds-roms-browser.md) (auf Englisch) so, wie sie ist.

Für den umgekehrten Weg [komprimierst du eine Nintendo-3DS-ROM zu Z3DS](convert-to-z3ds-browser.md). Für andere Container nutze [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch).
