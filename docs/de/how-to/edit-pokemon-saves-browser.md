# Pokémon-Spielstände online bearbeiten

Bearbeite einen Pokémon-Spielstand lokal im Browser und lade eine Kopie mit automatisch reparierten Prüfsummen herunter.

Prüfsummen sind die Prüfcodes, mit denen Spiele auf Beschädigungen prüfen. Deine Originaldatei bleibt unverändert.

Es funktioniert mit den Hauptspielen von Rot und Blau bis Omega Rubin und Alpha Saphir. Generationen I bis III und V bearbeiten Trainer, Geld und Orden. Generation IV bearbeitet Trainer-IDs, Geschlecht, Geld und Orden (nicht den Trainernamen). Generation VI bearbeitet nur Geld, Kampfpunkte und Poké-Meilen. [Siehe unterstützte Spiele](#welche-spiele-werden-unterst%C3%BCtzt).

Du brauchst die normale Spielstanddatei des Spiels, meist `.sav` oder `.srm`. Ein Emulator-Schnellspeicherstand (Savestate) funktioniert nicht.

<!-- START doctoc -->
## Table of contents

- [Spielstand bearbeiten](#spielstand-bearbeiten)
- [Bearbeiteten Spielstand testen](#bearbeiteten-spielstand-testen)
- [Kann ich einen ROM-Hack-Spielstand bearbeiten?](#kann-ich-einen-rom-hack-spielstand-bearbeiten)
- [Was du brauchst](#was-du-brauchst)
- [Welche Spiele werden unterstützt?](#welche-spiele-werden-unterst%C3%BCtzt)
- [Verwandte Themen](#verwandte-themen)

<!-- END doctoc -->

## Spielstand bearbeiten

1. Öffne den [Spielstand-Editor](https://rom-weaver.com/rom-save-editor) und füge deine Spielstanddatei hinzu. Im eingebauten Emulator gespielt? [Von dort öffnen](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (auf Englisch).
2. Wähle das Spiel, wenn der Editor fragt. Rot und Blau teilen sich ein Layout. Das gilt auch für Gold und Silber, Rubin und Saphir sowie Feuerrot und Blattgrün.
3. Prüfe das Status-Abzeichen (wie **Spielstanddaten in Ordnung** oder **Gültig mit Warnungen**) und alle Warnungen. Wenn das Bearbeiten blockiert wird oder **Spielstanddaten beschädigt** erscheint, stelle eine funktionierende Sicherung wieder her.
4. Nutze **Eigenschaft suchen**, um nach einem Feld wie Geld oder einem Orden zu suchen, und ändere es.
5. Wähle **Änderungen in der Vorschau anzeigen** und dann **Bearbeitete Kopie schreiben**. Das erstellt die Datei und startet den Download, sofern dein Browser es zulässt. Falls die Datei nicht automatisch heruntergeladen wurde, wähle **Bearbeitete Kopie herunterladen**.

Der Editor aktualisiert die Prüfsummen des Spielstands automatisch, sodass das Spiel ihn weiterhin akzeptiert. Dateien bleiben auf deinem Gerät.

## Bearbeiteten Spielstand testen

Lade die bearbeitete Kopie in deinen Emulator. Oder wähle **ROM wählen und testen**, um sie im Browser zu spielen. [Die bearbeitete Kopie testen](../../how-to/edit-game-saves.md#test-the-edited-copy) (auf Englisch) behandelt beides.

## Kann ich einen ROM-Hack-Spielstand bearbeiten?

Der Editor listet nur offizielle Handels-Spiele auf. Ein ROM-Hack-Spielstand öffnet sich nur, wenn er die Prüfungen des Handels-Spiels besteht. Selbst wenn er sich öffnet, speichert der Hack Daten möglicherweise an anderen Stellen. Teste die bearbeitete Kopie immer, bevor du dich darauf verlässt.

## Was du brauchst

- Die normale Spielstanddatei deines Spiels (meist eine `.sav`- oder `.srm`-Datei aus deinem Emulator). Ein Emulator-Schnellspeicherstand funktioniert nicht.
- Für Nintendo-DS-Spiele entweder eine einfache 512-KiB-`.sav`-Datei oder eine DeSmuME-`.dsv`-Datei.
- Für Game-Boy-Advance-Spiele öffnet auch ein GameShark-SP-Cheatmodul-Spielstand (`.sps`, `.xps` oder `.gsv`). Die bearbeitete Kopie behält dieses Format.
- Für Nintendo-3DS-Spiele die entschlüsselte `main`-Spielstanddatei, die mit einem 3DS-Spielstand-Manager wie Checkpoint exportiert wurde (nicht direkt von der 3DS-SD-Karte kopiert). Dateien von X und Y sind 415.232 Bytes groß; Dateien von Omega Rubin und Alpha Saphir sind 483.328 Bytes groß.

## Welche Spiele werden unterstützt?

- Game Boy: Rote Edition, Blaue Edition und Gelbe Edition.
- Game Boy Color: Goldene Edition, Silberne Edition und Kristall-Edition.
- Game Boy Advance: Rubin-, Saphir-, Smaragd-, Feuerrote und Blattgrüne Edition.
- Nintendo DS: Diamant-, Perl-, Platin-, HeartGold-, SoulSilver-, Schwarz-, Weiß-, Schwarz 2 und Weiß 2.
- Nintendo 3DS: X, Y, Omega Rubin und Alpha Saphir.

Diese Profile sind für englische Handelsversionen der Spiele gedacht. Du kannst weder Pokémon im Team noch im PC-Boxensystem ändern. Prüfe [Bearbeitbare Felder](../../reference/save-editor.md#editable-fields) (auf Englisch), um zu sehen, was jede Generation bearbeiten lässt, etwa Items oder Pokédex-Einträge. Generation IV hat keine Pokédex- oder Inventarfelder, und Generation V hat keine Pokédex-Felder.

Die Mystery-Dungeon-Spiele, das Pokémon-Sammelkartenspiel und Pokémon Snap haben eigene Profile. Das gilt auch für die GameCube-Spiele Pokémon Colosseum, Pokémon XD und Pokémon Box. Siehe [Spiele nach Plattform](../../reference/save-editor.md#games-by-platform) (auf Englisch).

## Verwandte Themen

- [Den Online-Spielstand-Editor nutzen](../../how-to/edit-game-saves.md) (auf Englisch): Erkennung, Sicherheitsprüfungen und Sicherungen für jedes unterstützte Spiel.
- [Unterstützung des Spielstand-Editors](../../reference/save-editor.md) (auf Englisch): Felder, Erkennung und Sicherheitsregeln für jede Generation.
- [Einen Spielstand mit der CLI bearbeiten](../../how-to/cli-save.md) (auf Englisch): dieselben Änderungen im Terminal.
