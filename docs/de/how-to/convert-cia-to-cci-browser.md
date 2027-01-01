# CIA in CCI umwandeln

Wandle eine entschlüsselte Nintendo-3DS-`.cia`-Datei im Browser in ein `.cci`-Kartuschen-Image um, das direkt in Emulatoren läuft.

Eine `.cia` ist ein installierbares 3DS-Paket. ROM Weaver wandelt nur `.cia` in `.cci` um, nicht `.cci` in `.cia`. Dateien bleiben auf deinem Gerät.

<!-- START doctoc -->
## Table of contents

- [CIA umwandeln](#cia-umwandeln)
- [Mit einem Übungspaket testen](#mit-einem-%C3%BCbungspaket-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis prüfen](#ergebnis-pr%C3%BCfen)

<!-- END doctoc -->

## CIA umwandeln

1. Öffne [Umwandeln](https://rom-weaver.com/convert-files).
2. Füge eine `.cia`-Datei unter **Eingaben** (bei **ROMs und Dateien**) hinzu. Du kannst sie auch hier ablegen oder **CIA-Datei wählen** auf dieser Seite nutzen.
3. Behalte in **Ausgabe** den Eintrag **CCI** bei. Ändere den Dateinamen, wenn du möchtest (ohne Dateiendung).
4. Wähle **Umwandeln und herunterladen** (oder **Umwandeln** in manchen mobilen Browsern).
5. Die `.cci`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht automatisch gespeichert wurde, wähle **Erneut herunterladen** (oder **Herunterladen**) neben dem Dateinamen.

Die Spieldaten im Paket werden unverändert kopiert. Um die `.cia` selbst zu verkleinern, ohne ein Kartuschen-Image zu erstellen, wähle in **Ausgabe** stattdessen **.zcia**.

Lass die Seite offen, bis Umwandlung und Download abgeschlossen sind. Um die Umwandlung zu stoppen, wähle die Abbrechen-Schaltfläche (**×**) in der Fortschrittsleiste.

Eine `.cia` in `.cci` umzubenennen wandelt sie nicht um. Eine `.cci` und eine Kartuschen-`.3ds` haben dasselbe Format; du kannst das `.cci`-Ergebnis also in `.3ds` umbenennen, wenn dein Emulator `.3ds` erwartet.

Wenn deine Datei eine `.zcia` ist, [entpacke sie zuerst](extract-z3ds-browser.md). Wenn sie in einem `.zip`- oder `.7z`-Archiv liegt, extrahiere zuerst dieses Archiv und füge dann die `.cia` selbst hinzu.

## Mit einem Übungspaket testen

Speichere [practice-package.cia](../../samples/practice-discs/practice-package.cia) und füge sie zu Umwandeln hinzu. Diese 17.216 Bytes große Datei ist eine kleine Testdatei und kein echtes Spiel; ein Emulator kann sie nicht starten.

Umwandeln erstellt `practice-package.cci` mit 18.944 Bytes. Ihre SHA-1-Prüfsumme (digitaler Fingerabdruck) in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) lautet `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| Die Datei **ist verschlüsselt** | ROM Weaver hat keine Konsolenschlüssel. Entschlüssle die `.cia` zuerst mit einem Werkzeug, das Schlüssel deiner eigenen 3DS-Konsole nutzt, und wandle dann die entschlüsselte Kopie um. |
| Die Datei **ist ein Update, herunterladbarer Inhalt oder ein Systemtitel** | Nur Spiele, Demos und Homebrew lassen sich in Kartuschen-Images umwandeln. Installiere Updates, DLCs oder Systemtitel stattdessen in deinem Emulator oder auf deiner Konsole. |
| Die Datei ist **abgeschnitten** | Die Datei ist unvollständig. Vergleiche ihre Größe mit der Quelle und kopiere oder lade sie erneut herunter. |

## Ergebnis prüfen

Öffne die `.cci`-Datei in deinem Emulator. Behalte die ursprüngliche `.cia`, bis du das Ergebnis geprüft hast.

Wenn Umwandeln warnt, dass der Inhalt **nicht zu seinem SHA-256 passt**, ist die `.cia` möglicherweise beschädigt. Manche Entschlüsselungswerkzeuge lassen den alten Hash zurück, daher kann auch eine funktionierende Datei diese Warnung zeigen.

Der neue Kartuschen-Header hat keine Nintendo-Signatur (er ist unsigniert); Emulatoren können ihn daher starten, während echte Konsolen oder Flashkarten ihn möglicherweise ablehnen. Zwei umgewandelte Homebrew-Pakete starten in Azahar 2127.1.1. Echte Konsolen, Flashkarten und kommerzielle Spiele mit Speicherdaten sind ungetestet.

Um das Ergebnis kleiner zu machen, [komprimiere es zu ZCCI](convert-to-z3ds-browser.md). Für die Umwandlung in einem Terminal nutze die [CLI-Archivanleitung](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (auf Englisch). Die [Formatreferenz](../../reference/formats.md#cia-to-cci) (auf Englisch) listet auf, was der neue Header enthält.
