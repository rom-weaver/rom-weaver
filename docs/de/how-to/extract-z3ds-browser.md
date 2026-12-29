# Z3DS oder ZCCI in CCI umwandeln

Für Kartuschen-Dumps benennst du `.3ds` in `.cci` um oder umgekehrt. [Wandle eine entschlüsselte `.cia` in `.cci` um](convert-cia-to-cci-browser.md). Entpacke `.z3ds` oder `.zcci` hier ohne Uploads.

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
2. Füge eine Datei `.z3ds`, `.zcci`, `.zcxi`, `.zcia` oder `.z3dsx` unter **Archiv** hinzu, wähle sie mit **Z3DS-Datei wählen** auf dieser Seite oder lege sie hier ab, um Extrahieren damit zu öffnen.
3. Warte, bis die unkomprimierte Datei unter **Dateien** erscheint.
4. Lass diese Datei ausgewählt und wähle **1 Datei herunterladen**.
5. Speichere den Download, bevor du eine weitere komprimierte Datei hinzufügst.

Lass die Seite offen, bis Extraktion und Download abgeschlossen sind. Um die Extraktion zu stoppen, nutze das Abbrechen-Steuerelement in der Fortschrittsleiste.

Wenn deine komprimierte Datei in einem ZIP- oder 7z-Archiv liegt, kannst du stattdessen dieses Archiv hinzufügen. Extrahieren öffnet auch unterstützte Container, die es darin findet.

## Mit einer Übungskartusche testen

Speichere [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci) und füge sie zu Extrahieren hinzu. Diese 484 Bytes große Datei ist ein synthetisches Kartuschen-Image, kein Spiel. Ein Emulator kann sie nicht starten.

Extrahieren erstellt `practice-cartridge.cci` mit 1048576 Bytes. Der SHA-1 in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum) lautet `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Extrahierten Dateinamen prüfen

Verwende den Dateinamen, der unter **Dateien** angezeigt wird. Aus `.zcia` wird `.cia`, aus `.zcci` wird `.cci`, aus `.zcxi` wird `.cxi` und aus `.z3dsx` wird `.3dsx`.

Aus einer `.z3ds` kann eine `.cci` werden, wenn ihr Inhalt ein Kartuschen-Image kennzeichnet. Es entsteht nicht immer ein Dateiname mit `.3ds`.

Eine `.zcci` ist ein `.cci`-Kartuschen-Image, das mit Z3DS komprimiert wurde. Beim Entpacken erhältst du wieder die `.cci`-Datei.

Die [Z3DS-Dateinamenreferenz](../../reference/formats.md#z3ds-filename-variants) (auf Englisch) zeigt die vollständige Zuordnung. Das Umbenennen von `.zcia` in `.z3ds` wandelt CIA-Inhalte nicht in ein Kartuschen-Image um. Dafür musst du [CIA in CCI umwandeln](convert-cia-to-cci-browser.md).

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei ist innen kein Z3DS, egal was der Name sagt. Besorge die ursprüngliche komprimierte Datei erneut. |
| Die Extraktion bricht mit einem Fehler ab | Die Datei ist unvollständig oder beschädigt. Vergleiche Größe oder Prüfsumme mit der Quelle und kopiere oder lade sie erneut herunter. |
| Der Emulator lehnt die extrahierte Datei ab | Die Extraktion entschlüsselt keine ROM. Prüfe, ob dein Emulator eine entschlüsselte Kopie braucht. |

## Ergebnis und Speicher prüfen

Öffne die extrahierte Datei in einem kompatiblen Emulator oder Werkzeug. Die Extraktion entfernt nur die Komprimierung; sie entschlüsselt die ROM weder noch ändert sie ihr zugrunde liegendes Format.

Wenn du die ursprüngliche unkomprimierte Datei hast, vergleiche ihre Prüfsumme mit dem Download in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum).

Stelle sicher, dass Browser und Downloadziel genug freien Speicher für die unkomprimierte Datei haben. Behalte die komprimierte Kopie, bis du den Download prüfst.

Für einen Patch musst du nicht zuerst entpacken: [Patche die 3DS-ROM](../../how-to/patch-3ds-roms-browser.md) (auf Englisch) so, wie sie ist.

Für den umgekehrten Weg [komprimierst du eine Nintendo-3DS-ROM zu Z3DS](convert-to-z3ds-browser.md). Für andere Container nutze [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch).
