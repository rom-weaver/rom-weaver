# Pokémon-Spielstände online bearbeiten

Bearbeite Pokémon-Spielstände der Generationen I bis VI im Browser. Generationen I bis V bieten Trainer, Geld und Orden, Generation VI Geld und Kampfpunkte.

<!-- START doctoc -->
## Table of contents

- [Welche Spiele werden unterstützt?](#welche-spiele-werden-unterst%C3%BCtzt)
- [Was du brauchst](#was-du-brauchst)
- [Spielstand bearbeiten](#spielstand-bearbeiten)
- [Bearbeiteten Spielstand testen](#bearbeiteten-spielstand-testen)
- [Kann ich einen ROM-Hack-Spielstand bearbeiten?](#kann-ich-einen-rom-hack-spielstand-bearbeiten)
- [Verwandte Themen](#verwandte-themen)

<!-- END doctoc -->

## Welche Spiele werden unterstützt?

- Game Boy: Rote Edition, Blaue Edition und Gelbe Edition.
- Game Boy Color: Goldene Edition, Silberne Edition und Kristall-Edition.
- Game Boy Advance: Rubin-, Saphir-, Smaragd-, Feuerrote und Blattgrüne Edition.
- Nintendo DS: Diamant-, Perl-, Platin-, HeartGold-, SoulSilver-, Schwarz-, Weiß-, Schwarz 2 und Weiß 2.
- Nintendo 3DS: X, Y, Omega Rubin und Alpha Saphir.

Für diese Spiele liest der Editor die englischen Handels-Layouts. Er kann weder Pokémon im Team noch im Boxensystem ändern. [Bearbeitbare Felder](../../reference/save-editor.md#editable-fields) (auf Englisch) listet auf, was jede Generation anbietet. Generation IV hat keine Pokédex- oder Inventarfelder. Generation VI hat nur Geld, Kampfpunkte und Poké-Meilen.

Die Mystery-Dungeon-Spiele, das Pokémon-Sammelkartenspiel und Pokémon Snap haben eigene Profile. Das gilt auch für die GameCube-Spiele Pokémon Colosseum, Pokémon XD und Pokémon Box. Siehe [Spiele nach Plattform](../../reference/save-editor.md#games-by-platform) (auf Englisch).

## Was du brauchst

- Den Batterie-Spielstand des Spiels, meist eine `.sav`- oder `.srm`-Datei aus deinem Emulator. Ein Emulator-Savestate funktioniert nicht.
- Für Nintendo-DS-Spiele den rohen 512-KiB-Spielstand oder eine DeSmuME-`.dsv`.
- Für Game-Boy-Advance-Spiele öffnet auch ein GameShark-SP-Export (`.sps`, `.xps` oder `.gsv`). Die bearbeitete Kopie behält diese Hülle.
- Für Nintendo-3DS-Spiele die entschlüsselte `main`-Spielstanddatei. X und Y nutzen 415232 Bytes. Omega Rubin und Alpha Saphir nutzen 483328 Bytes.

## Spielstand bearbeiten

Um einen Spielstand aus dem eingebauten Emulator zu öffnen oder das Spiel vor dem Hinzufügen der Datei zu wählen, siehe [Weitere Wege zum Öffnen eines Spielstands](../../how-to/edit-game-saves.md#other-ways-to-open-a-save) (auf Englisch).

1. Öffne den [Spielstand-Editor](https://rom-weaver.com/rom-save-editor).
2. Füge die Spielstanddatei hinzu.
3. Wähle das Spiel, wenn der Editor fragt. Rot und Blau teilen sich ein Layout. Das gilt auch für Gold und Silber, Rubin und Saphir sowie Feuerrot und Blattgrün.
4. Prüfe das Integritätsergebnis. Wenn Prüfungen die Bearbeitung blockieren, stelle eine bekannte Sicherung wieder her.
5. Nutze **Eigenschaft suchen**, um ein Feld wie Geld oder einen Orden zu finden.
6. Ändere die Felder und wähle **Änderungen in der Vorschau anzeigen**.
7. Wähle **Bearbeitete Kopie schreiben**. Falls die Datei nicht gespeichert wurde, wähle **Bearbeitete Kopie herunterladen**.

Der Editor repariert die Prüfsummen des Spielstands. Deine Originaldatei bleibt unverändert.

## Bearbeiteten Spielstand testen

Lade die Kopie in deinen Emulator oder wähle **ROM wählen und testen**, um sie im Browser zu spielen. [Die bearbeitete Kopie testen](../../how-to/edit-game-saves.md#test-the-edited-copy) (auf Englisch) behandelt beides.

## Kann ich einen ROM-Hack-Spielstand bearbeiten?

Der Editor listet nur Handels-Spiele auf. Ein Hack-Spielstand öffnet sich nur, wenn er die Prüfungen des Handels-Spiels besteht. Das Bestehen beweist nicht, dass der Hack dieselben Datenspeicherorte nutzt. Teste die bearbeitete Kopie, bevor du dich darauf verlässt.

## Verwandte Themen

- [Den Online-Spielstand-Editor nutzen](../../how-to/edit-game-saves.md) (auf Englisch): Erkennung, Sicherheitsprüfungen und Sicherungen für jedes unterstützte Spiel.
- [Unterstützung des Spielstand-Editors](../../reference/save-editor.md) (auf Englisch): Felder, Erkennung und Integritätsregeln für jede Generation.
- [Einen Spielstand mit der CLI bearbeiten](../../how-to/cli-save.md) (auf Englisch): dieselben Änderungen im Terminal.
