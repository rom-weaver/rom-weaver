# 3DS zu Z3DS und ZCCI komprimieren

Verkleinere 3DS-Dateien im Browser in Z3DS-Formate, damit sie weniger Platz brauchen und weiter in Emulatoren wie Azahar laden.

Dateien bleiben auf deinem Gerät. Unterstützte Eingaben sind Kartuschenspiele (`.3ds`, `.cci`), Installationspakete (`.cia`) sowie eigenständige Apps oder Homebrew (`.cxi`, `.app`, `.3dsx`). Komprimieren macht aus `.3ds` oder `.cci` `.zcci`, aus `.cxi` oder `.app` `.zcxi`, aus `.cia` `.zcia` und aus `.3dsx` `.z3dsx`.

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
2. Füge eine Datei `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx` oder `.app` unter **Eingaben** hinzu. Du kannst auch **Nintendo-3DS-Datei wählen** auf dieser Seite nutzen oder die Datei hier ablegen, um Komprimieren damit zu öffnen.
3. Entferne alle anderen Dateien aus **Eingaben**, bevor du das Ausgabeformat wählst.

Für eine ROM in einer `.zip`-, `.7z`- oder bereits komprimierten 3DS-Datei füge diese Datei zu Komprimieren hinzu. Wähle die ROM darin aus und wähle dann **1 Datei hinzufügen**.

## Komprimierte Datei erstellen

1. Wähle in **Ausgabe** das passende komprimierte Format (**.zcci** für `.3ds`/`.cci`, **.zcxi** für `.cxi`/`.app`, **.zcia** für `.cia` oder **.z3dsx** für `.3dsx`).
2. Ändere den Ausgabedateinamen, wenn du möchtest (ohne Dateiendung).
3. Behalte die Standard-Komprimierungsstufe bei oder öffne **Optionen**, um sie zu ändern.
4. Wähle **Komprimieren und herunterladen** (oder **Komprimieren** in manchen mobilen Browsern) und warte, bis es fertig ist.
5. Die komprimierte Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht automatisch gespeichert wurde, wähle **Erneut herunterladen** (oder **Herunterladen**) neben dem Dateinamen.

Komprimieren zeigt genau die komprimierte Endung an, die zur hinzugefügten Datei passt (aus `.3ds` wird zum Beispiel **.zcci**, aus `.cia` wird **.zcia**). Behalte die Endung bei, die Komprimieren vergibt. Die [Z3DS-Dateinamenreferenz](../../reference/formats.md#z3ds-filename-variants) (auf Englisch) listet jede Zuordnung auf.

Wenn das komprimierte Format in **Ausgabe** fehlt, prüfe die Dateiendung und behalte nur eine Datei in **Eingaben**. Eine umbenannte Dateiendung wandelt den Inhalt nicht um, und die Komprimierung schlägt fehl, wenn die Datei keine echten 3DS-Daten enthält.

## Mit einer Übungskartusche testen

[Extrahiere](extract-z3ds-browser.md) [practice-cartridge.zcci](../../samples/practice-discs/practice-cartridge.zcci), um `practice-cartridge.cci` zu erhalten, eine 1.048.576 Bytes große Testdatei (kein echtes Spiel). Füge sie zu Komprimieren hinzu und wähle **.zcci**, um `practice-cartridge.zcci` zu erstellen.

Extrahiere deine neue Datei und prüfe `practice-cartridge.cci` in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum). Ihre SHA-1-Prüfsumme (digitaler Fingerabdruck) ist beide Male `71a452b2343241da261b0efb08603f1a9b1e3c1c`, weil Z3DS verlustfrei ist (es gehen keine Daten verloren und nichts wird verändert).

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **.zcci**, **.zcxi**, **.zcia** oder **.z3dsx** fehlt in **Ausgabe** | Behalte eine Datei in **Eingaben** und prüfe, ob ihre Endung in der [Liste oben](#nintendo-3ds-datei-hinzuf%C3%BCgen) steht. |
| Die Komprimierung schlägt fehl | Die Datei enthält keine gültigen 3DS-Daten, egal was ihr Name sagt. Kopiere oder lade die ursprüngliche Datei erneut herunter. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) (auf Englisch). |

## Ergebnis prüfen

Teste die komprimierte Datei in einem Emulator, der ihr Z3DS-Format unterstützt. Behalte die Originaldatei, bis du das Ergebnis geprüft hast.

Um die unkomprimierten Daten zu prüfen, [extrahiere die komprimierte Datei](extract-z3ds-browser.md), füge sie zu [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) hinzu und füge die ursprüngliche Prüfsumme in **Mit einer erwarteten Prüfsumme vergleichen** ein.

Halte genug freien Speicher für die Originaldatei und die komprimierte Ausgabe bereit. Die Komprimierung entfernt keine Nintendo-Konsolenverschlüsselung (ein verschlüsselter Dump startet im Emulator also weiterhin nicht). Sie wandelt auch kein `.cia`-Installationspaket in ein Kartuschen-Image um; dafür folge [CIA in CCI umwandeln](convert-cia-to-cci-browser.md).

Um zuerst einen Mod oder eine Übersetzung anzuwenden, [patche die 3DS-ROM](../../how-to/patch-3ds-roms-browser.md) (auf Englisch); die Seite **Anwenden** kann die gepatchte Datei komprimiert speichern.

[Komprimierungsformate vergleichen](../../explanation/compression-formats.md#3ds-rom-compression-z3ds) (auf Englisch) erklärt die Z3DS-Kompatibilität. Für GameCube- und Wii-Discs nutze [ISO in RVZ umwandeln](convert-to-rvz-browser.md).
