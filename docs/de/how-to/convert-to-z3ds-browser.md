# 3DS zu Z3DS und ZCCI komprimieren

Komprimiere 3DS-Dateien wie `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` oder `.app` im Browser zu Z3DS. Die Dateien bleiben auf deinem Gerät.

<!-- START doctoc -->
## Table of contents

- [Nintendo-3DS-Datei hinzufügen](#nintendo-3ds-datei-hinzuf%C3%BCgen)
- [Komprimierte Datei erstellen](#komprimierte-datei-erstellen)
- [Mit einer Übungskartusche testen](#mit-einer-%C3%BCbungskartusche-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis prüfen](#ergebnis-pr%C3%BCfen)

<!-- END doctoc -->

## Nintendo-3DS-Datei hinzufügen

1. Öffne [Komprimieren](https://rom-weaver.com/compress-files).
2. Füge eine Datei `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` oder `.app` unter **Eingaben** hinzu, wähle sie mit **Nintendo-3DS-Datei wählen** auf dieser Seite oder lege sie hier ab, um Komprimieren damit zu öffnen.
3. Entferne andere Dateien, bevor du das Ausgabeformat wählst.

Für eine ROM in ZIP, 7z oder einer bereits komprimierten 3DS-Datei füge diese Datei zu Komprimieren hinzu. Wähle die ROM und dann **1 Datei hinzufügen**.

## Komprimierte Datei erstellen

1. Wähle in **Ausgabe** den Eintrag **Z3DS**.
2. Gib den Ausgabedateinamen ohne Endung ein.
3. Behalte die Standard-Komprimierungsstufe bei oder öffne **Optionen**, um sie zu ändern.
4. Wähle **Komprimieren und herunterladen** und warte auf das Ergebnis.
5. Die komprimierte Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Herunterladen**.

Die Z3DS-Option deckt alle unterstützten 3DS-Untertypen ab. Beispielsweise wird aus einer `.cia`-Eingabe die Datei `.zcia`, aus `.3dsx` wird `.z3dsx`.

Behalte die Endung bei, die Komprimieren vergibt. Die [Z3DS-Dateinamenreferenz](../../reference/formats.md#z3ds-filename-variants) (auf Englisch) listet die Zuordnung auf.

Wenn Z3DS nicht verfügbar ist, prüfe die Endung der Eingabe und behalte nur eine Datei in **Eingaben**. Eine geänderte Endung konvertiert den Inhalt nicht, und die Z3DS-Komprimierung schlägt für Dateien ohne 3DS-Inhalt fehl.

## Mit einer Übungskartusche testen

Extrahiere [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci), um `practice-cartridge.cci` zu erhalten, ein 1048576 Bytes großes synthetisches Kartuschen-Image. Füge es zu Komprimieren hinzu und wähle **Z3DS**. Die Ausgabe heißt `practice-cartridge.zcci`.

Extrahiere deine neue Datei und prüfe die CCI erneut. Ihr SHA-1 ist beide Male `71a452b2343241da261b0efb08603f1a9b1e3c1c`, weil Z3DS verlustfrei ist.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **Z3DS** fehlt in **Ausgabe** | Behalte eine Datei in **Eingaben** und prüfe, ob ihre Endung in der [Liste oben](#nintendo-3ds-datei-hinzuf%C3%BCgen) steht. |
| Die Komprimierung schlägt fehl | Die Datei hat keinen 3DS-Inhalt, egal was der Name sagt. Besorge die ursprüngliche Datei erneut. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (auf Englisch). |

## Ergebnis prüfen

Teste die komprimierte Datei in einem Emulator, der ihren Z3DS-Untertyp unterstützt. Behalte die Originaldatei, bis du das Ergebnis geprüft hast.

Um die unkomprimierten Bytes zu prüfen, [extrahiere die komprimierte Datei](extract-z3ds-browser.md). Vergleiche ihre Prüfsumme mit dem Original in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum).

Halte genug freien Speicher für Original und komprimierte Ausgabe bereit. Die Komprimierung entschlüsselt keine ROM und wandelt kein CIA-Paket in ein Kartuschen-Image um. Um eines umzuwandeln, folge [CIA in CCI umwandeln](convert-cia-to-cci-browser.md).

Um das Spiel zuerst zu ändern, [patche die 3DS-ROM](../../how-to/patch-3ds-roms-browser.md) (auf Englisch); Anwenden kann sie komprimiert speichern.

[Komprimierungsformate vergleichen](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (auf Englisch) erklärt die Z3DS-Kompatibilität. Für GameCube- und Wii-Discs nutze [ISO in RVZ umwandeln](convert-to-rvz-browser.md).
