# ISO in RVZ umwandeln

Komprimiere eine GameCube- oder Wii-ISO mit diesem RVZ-Konverter lokal im Browser zu RVZ, ohne Dateien hochzuladen und ohne Konto.

<!-- START doctoc -->
## Table of contents

- [ISO hinzufügen](#iso-hinzuf%C3%BCgen)
- [RVZ erstellen](#rvz-erstellen)
- [Mit einer Übungsdisc testen](#mit-einer-%C3%BCbungsdisc-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis prüfen](#ergebnis-pr%C3%BCfen)

<!-- END doctoc -->

## ISO hinzufügen

1. Öffne [Komprimieren](https://rom-weaver.com/compress-files).
2. Füge eine GameCube- oder Wii-Datei `.iso`, `.gcm` oder `.wbfs` unter **Eingaben** hinzu, wähle sie mit **ISO-Datei wählen** auf dieser Seite oder lege sie hier ab, um Komprimieren damit zu öffnen.
3. Entferne andere Dateien, bevor du das Ausgabeformat wählst.

Verwende ein gültiges GameCube- oder Wii-Disc-Image. Das Umbenennen des Images einer anderen Konsole in `.iso` macht es nicht mit RVZ kompatibel.

Komprimieren akzeptiert eine ganze `.wbfs`-Datei. Wenn deine Datei in `.wbf1` und weitere Teile aufgeteilt ist, [extrahiere sie zuerst nach ISO](../../how-to/extract-files-browser.md) (auf Englisch).

Für eine Disc in einem ZIP-, 7z- oder anderen unterstützten Container füge den Container zu Komprimieren hinzu. Wähle das Disc-Image und dann **1 Datei hinzufügen**.

## RVZ erstellen

1. Wähle in **Ausgabe** den Eintrag **RVZ**.
2. Gib den Ausgabedateinamen ohne Endung ein.
3. Behalte die Standard-Komprimierungseinstellungen bei oder öffne **Optionen**, um Stufe oder Blockgröße zu ändern.
4. Wähle **Komprimieren und herunterladen** und warte auf das Ergebnis.
5. Die `.rvz`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Herunterladen**.

Die Blockgröße ist standardmäßig 131072 Bytes. Gib eine Zweierpotenz zwischen 32768 und 1073741824 Bytes ein, etwa 32768, 65536 oder 1048576. Ungültige Werte zeigen einen Fehler, bevor die Komprimierung beginnt.

Wenn RVZ nicht verfügbar ist, prüfe, ob **Eingaben** nur ein kompatibles Disc-Image enthält. Mehrere Dateien bieten stattdessen die Archivausgabe an. Für eine `.iso`, die rom-weaver nicht als GameCube- oder Wii-Disc erkennt, etwa ein DVD-Image, wird RVZ nicht angeboten.

Lass die Seite offen, bis Komprimierung und Download abgeschlossen sind. Um die Komprimierung zu stoppen, nutze das Abbrechen-Steuerelement in der Fortschrittsleiste.

## Mit einer Übungsdisc testen

Extrahiere [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz), um `practice-disc.iso` zu erhalten, ein 1048576 Bytes großes synthetisches GameCube-Image. Füge die ISO zu Komprimieren hinzu und wähle **RVZ**.

Extrahiere deine neue RVZ-Datei und prüfe die ISO erneut. Ihr SHA-1 ist beide Male `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`, weil RVZ verlustfrei ist.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **RVZ** fehlt in **Ausgabe** | Behalte eine `.iso`, `.gcm` oder `.wbfs` in **Eingaben**. Sie muss eine GameCube- oder Wii-Disc enthalten, egal was der Name sagt. |
| Die Disc stammt von einer anderen Konsole | Nutze [CHD](convert-to-chd-browser.md) für ein CD- oder DVD-Image. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (auf Englisch). |

## Ergebnis prüfen

Öffne die RVZ-Datei in einem Emulator, der RVZ für deine Konsole unterstützt. Behalte die ursprüngliche ISO, bis du das Ergebnis geprüft hast.

Um die unkomprimierten Bytes zu vergleichen, [entpacke die RVZ-Datei wieder zu ISO](convert-rvz-to-iso-browser.md). Vergleiche die Prüfsumme dieser ISO mit der ursprünglichen in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum).

Halte genug freien Speicher für ISO und komprimierte Ausgabe bereit. Die Dateigröße hängt vom Disc-Inhalt und den Komprimierungseinstellungen ab.

Um das Spiel zuerst zu ändern, [patche die GameCube- oder Wii-Disc](../../how-to/patch-gamecube-wii-games-browser.md) (auf Englisch); Anwenden kann sie als RVZ speichern.

[Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht RVZ mit CHD und Z3DS. Für andere Discs nutze den [CHD-Konverter](convert-to-chd-browser.md), auch für [BIN/CUE in CHD umwandeln](convert-to-chd-browser.md).
