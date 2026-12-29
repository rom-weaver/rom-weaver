# CIA in CCI umwandeln

Wandle ein entschlüsseltes Nintendo-3DS-Paket `.cia` im Browser in ein `.cci`-Kartuschen-Image um. Nichts wird hochgeladen, und die Partitionen bleiben unverändert.

<!-- START doctoc -->
## Table of contents

- [CIA umwandeln](#cia-umwandeln)
- [Mit einem Übungspaket testen](#mit-einem-%C3%BCbungspaket-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis prüfen](#ergebnis-pr%C3%BCfen)

<!-- END doctoc -->

## CIA umwandeln

1. Öffne [Umwandeln](https://rom-weaver.com/convert-files).
2. Füge eine `.cia`-Datei hinzu. Du kannst sie auch hier ablegen oder **CIA-Datei wählen** auf dieser Seite nutzen.
3. Behalte in **Ausgabe** den Eintrag **CCI** bei. Ändere den Dateinamen, wenn du möchtest.
4. Wähle **Umwandeln**.
5. Die `.cci`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Herunterladen**.

Wenn du die `.cia` selbst in einer kleineren Datei speichern möchtest, wähle stattdessen **.zcia**. Das erzeugt kein Kartuschen-Image.

Lass die Seite offen, bis Umwandlung und Download abgeschlossen sind. Um die Umwandlung zu stoppen, nutze das Abbrechen-Steuerelement in der Fortschrittsleiste.

Eine umbenannte `.cia` ist keine `.cci`. Eine `.cci` und eine Kartuschen-`.3ds` haben dasselbe Format. Du kannst das Ergebnis in `.3ds` umbenennen.

Wenn deine Datei eine `.zcia` ist, [entpacke sie zuerst](extract-z3ds-browser.md). Wenn sie in einem ZIP- oder 7z-Archiv liegt, extrahiere zuerst das Archiv. Füge dann die `.cia` selbst hinzu.

## Mit einem Übungspaket testen

Speichere [practice-package.cia](../../samples/practice-discs/practice-package.cia) und füge sie zu Umwandeln hinzu. Diese 17216 Bytes große Datei ist synthetisch, kein Spiel. Ein Emulator kann sie nicht starten.

Umwandeln erstellt `practice-package.cci` mit 18944 Bytes. Der SHA-1 in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum) lautet `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| Die Datei **ist verschlüsselt** | rom-weaver hat keine Konsolenschlüssel. Entschlüssele die CIA mit einem Werkzeug, das Schlüssel deiner eigenen Konsole nutzt. Wandle dann die entschlüsselte Kopie um. |
| Die Datei **ist ein Update, herunterladbarer Inhalt oder ein Systemtitel** | Diese haben keine Kartuschenform. Installiere die CIA stattdessen in deinem Emulator oder auf deiner Konsole. |
| Die Datei ist **abgeschnitten** | Die Datei ist unvollständig. Vergleiche ihre Größe mit der Quelle und kopiere oder lade sie erneut herunter. |

## Ergebnis prüfen

Öffne die `.cci`-Datei in deinem Emulator. Behalte die `.cia`, bis du sie geprüft hast.

Wenn Umwandeln warnt, dass der Inhalt **nicht zu seinem SHA-256 passt**, ist die CIA möglicherweise beschädigt. Manche Entschlüsselungswerkzeuge behalten den alten Hash bei, daher kann auch eine gute Datei diese Warnung zeigen.

Der neue Kartuschen-Header ist nicht signiert. Zwei umgewandelte Homebrew-Pakete starten in Azahar 2127.1.1. Die Umwandlung ist auf einer Konsole oder Flashkarte ungetestet. Auch echte Spiele mit Speicherdaten sind ungetestet.

Um das Ergebnis kleiner zu machen, [komprimiere es zu ZCCI](convert-to-z3ds-browser.md). Für die Umwandlung in einem Terminal nutze die [CLI-Archivanleitung](../../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) (auf Englisch). Die [Formatreferenz](../../reference/formats.md#cia-to-cci) (auf Englisch) listet auf, was der neue Header enthält.
