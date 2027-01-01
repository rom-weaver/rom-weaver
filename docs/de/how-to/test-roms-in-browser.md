# ROMs im Browser spielen und testen

Spiele und teste lokale ROMs und gepatchte Spiele direkt im eingebauten [ROM-Emulator](https://rom-weaver.com/rom-emulator) im Browser, bevor du sie herunterlädst.

Es sind keine Uploads und kein Konto nötig; deine Spielstände bleiben in deinem Browser.

<!-- START doctoc -->
## Table of contents

- [Unterstützte Systeme](#unterst%C3%BCtzte-systeme)
- [ROM laden](#rom-laden)
- [Gespielte ROMs testen](#gespielte-roms-testen)
- [Spielstände und Speichern](#spielst%C3%A4nde-und-speichern)
- [Spielstände exportieren und wiederherstellen](#spielst%C3%A4nde-exportieren-und-wiederherstellen)
- [Vollbild und weitere Funktionen](#vollbild-und-weitere-funktionen)
- [Mit einem Freund spielen](#mit-einem-freund-spielen)
- [MSU-1-Audio, Server und Speicher](#msu-1-audio-server-und-speicher)

<!-- END doctoc -->

## Unterstützte Systeme

Der Browser-Emulator spielt Spiele für diese Systeme:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube und Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X und Saturn.
- Atari: 2600, 7800 und Lynx.
- NEC: PC Engine, TurboGrafx-16 und SuperGrafx.
- SNK: Neo Geo Pocket und Neo Geo Pocket Color.
- Bandai: WonderSwan und WonderSwan Color.
- Sony: PlayStation, PlayStation 2 und PSP.

Für Dreamcast oder Sega CD brauchst du einen Emulator für diese Konsole. PlayStation 2 nutzt das eingebaute [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS) und Saturn nutzt [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios), du brauchst also keine eigene Start-Firmware (BIOS-Datei). Bei GameCube kannst du ein Disc-Image oder ein eigenständiges GameCube-Programm (`.dol`-Datei) laden. Dass ROM Weaver eine ROM umwandelt, patcht oder identifiziert, heißt nicht, dass der Browser-Player sie unterstützt. Die genauen Plattform- und Kernlimits listet die [Emulator-Unterstützung](../../reference/emulator-support.md) (auf Englisch). Eigene Konsolenanleitungen gibt es für [PlayStation 2](../../how-to/play-ps2-games-browser.md), [GameCube und Wii](../../how-to/play-gamecube-wii-games-browser.md) und [Nintendo 3DS](../../how-to/play-3ds-roms-browser.md) (auf Englisch).

## ROM laden

1. Öffne den [ROM-Emulator](https://rom-weaver.com/rom-emulator).
2. Lege deine ROM auf **Load a game** ab oder wähle den Bereich aus, um eine Datei zu wählen. Ein ZIP- oder 7z-Archiv funktioniert auch – enthält es mehrere Spiele, wähle eines aus. Eine `.cue`-Datei und ihre `.bin`-Track-Dateien zählen als eine Auswahl.
3. Wenn der Player **Spielen** zeigt, wähle es aus.
4. Nutze die Steuerleiste neben dem Spiel zum Sichern, Laden oder Öffnen von **Menü**. **Menü** pausiert das Spiel; wähle **Weiter**, um zurückzukehren.

Das Menü enthält die Bereiche **Spielen**, **Speicherstände**, **Spielstand**, **Bild**, **Aufnahme**, **Steuerung**, **Cheats** und **Core-Optionen**. **Suchen** durchsucht alle Bereiche.

Das Spiel pausiert, wenn du zu einer anderen App oder einem anderen Tab wechselst oder den Bildschirm sperrst, und läuft weiter, wenn du zurückkehrst. Wenn Safari danach stumm bleibt, tippe einmal auf die Seite. Auf iPhone und iPad behält das Spiel den Ton auch im Lautlos-Modus.

PlayStation-, PlayStation-2- und Mega-Drive-(Genesis-)CHDs starten direkt; CHDs für andere Konsolen (wie Saturn) werden vorher entpackt.

Wenn du eine Übungsdatei brauchst, öffne den [geführten ROM-Emulator](https://rom-weaver.com/rom-emulator?guide=play). Er lädt eine winzige Homebrew-NES-ROM aus diesem Projekt.

## Gespielte ROMs testen

Um zu prüfen, ob ein Patch funktioniert, sende das Anwenden-Ergebnis direkt an den Browser-Player:

1. Lade deine ROM und die Patches auf der [Anwenden-Seite](https://rom-weaver.com/apply-rom-patches).
2. Öffne unter **Optionen** bei **Emulator nach dem Anwenden öffnen** die Auswahl und behalte **Mit Schaltfläche** (oder wähle **Automatisch**), dann wende die Patches an.
3. Wähle nach Abschluss von Anwenden **Spielen**. Ist die Schaltfläche deaktiviert, weil die Plattform nicht getestet werden kann, nutze einen anderen Emulator oder die Zielhardware.
4. Spiele weit genug, um den gepatchten Inhalt zu prüfen.
5. Kehre zu Anwenden zurück und lade das Ergebnis herunter, falls du es noch nicht heruntergeladen hast.

Ein Emulatortest beweist nicht, dass jeder Teil eines Patches funktioniert. Behalte die saubere Original-ROM und teste wichtige Stellen nach Möglichkeit auf der Zielhardware. Bestätige den genauen Dump mit [Prüfsumme](../../how-to/checksum-roms-browser.md) oder [Identifizieren](../../how-to/identify-roms-browser.md) (beide auf Englisch); erfolgreiches Spielen beweist die Prüfsumme nicht.

## Spielstände und Speichern

ROM Weaver speichert zwei Arten von Fortschritt: **Speicherstände** (sofortige Emulator-Schnappschüsse genau deines Moments) und **Spielstände im Spiel** (im Spiel selbst gespeicherte Daten, oft SRAM genannt).

**Sichern** in der Player-Leiste speichert einen Speicherstand im nächsten freien Slot. Sind alle neun Slots belegt, ersetzt **Sichern** den umrandeten Slot. Wähle **Laden**, um die Slots als Bilder zu sehen und einen zum Zurückspringen auszuwählen. Mit **Rückgängig** nimmst du einen Speicher-, Lade- oder Löschvorgang zurück.

Eine Meldung mit **Rückgängig** bleibt, bis du sie schließt, etwas anderes tust, das sich rückgängig machen lässt, oder den Slot überschreibst, den sie wiederherstellt. **Rückgängig** nach dem Laden oder einem Neustart verwirft den Fortschritt seitdem.

Hinweis: ROM Weaver 0.30.0 hat seine Emulator-Engines (Cores) aktualisiert; Speicherstände einer älteren Version laden daher möglicherweise nicht, im Spiel selbst gespeicherte Spielstände sind jedoch nicht betroffen.

Unter **Speicherstände** kannst du den Namen eines Slots wählen, um ihn zu ersetzen, herunterzuladen oder zu löschen. **Als Nächstes hier** legt fest, wohin der nächste Speichervorgang schreibt. Der Eintrag **Wo du gestoppt hast** hält die Stelle, die zuletzt mit **Stopp** gesichert wurde. Mit **Speicherstand-Datei laden** lädst du einen heruntergeladenen Stand. Die Hotkeys des Emulators nutzen dieselben Slots.

Der Spielstand des Spiels (SRAM) wird beim Spielen gespeichert. Unter **Spielstand** siehst du die letzten Spielstände und kannst einen älteren wählen, um von dort neu zu starten. **Aufbewahrte Spielstände** legt fest, wie viele Einträge die Liste behält (3, 5, 10 oder 20). Dort kannst du auch eine Spielstanddatei exportieren oder importieren. PlayStation 2, PSP, GameCube, Wii und Nintendo 3DS speichern auf eine gemeinsame Speicherkarte oder in Ordner und haben keine solche Liste.

Speicherstände und SRAM bleiben in diesem Browser. Jeder Spielstand nutzt die SHA-1-Prüfsumme der ROM als Kennung; deshalb findet dieselbe ROM ihren Spielstand auch nach dem Umbenennen der Datei. Auch eine PlayStation-, Saturn- oder GameCube-Disc findet ihren Spielstand nach dem Komprimieren oder Extrahieren, etwa von BIN zu CHD oder von ISO zu RVZ. Die [Browser-Speicher-IDs](../../reference/emulator-support.md#browser-save-ids) (auf Englisch) listen die Formate auf, die sich einen Spielstand teilen.

Die Karte über dem Spielbildschirm zeigt den Titel des Spiels, sonst den Dateinamen. Öffne darauf **Eigenschaften** für den vollständigen SHA-1 oder die Spielstand-ID einer Disc. **Spielstände & Speicher** zeigt denselben Wert als ROM-Fingerabdruck. Diese Werte brauchst du nur, wenn du ein Spielstandproblem untersuchst.

## Spielstände exportieren und wiederherstellen

Exportiere einen Spielstand, bevor du Browserdaten löschst oder zu einem anderen Browser wechselst. Nintendo 3DS speichert Spielstände im Spiel in Ordnern, daher erscheinen sie nicht unter **Emulator-Spielstände**.

1. Lade die ROM auf der [ROM-Emulator-Seite](https://rom-weaver.com/rom-emulator).
2. Erstelle einen Speicherstand über die Player-Leiste oder speichere im Spiel.
3. Öffne **Einstellungen** und wähle **Spielstände & Speicher**. Auf einem Telefon öffne **Menü** → **Speicher**.
4. Finde die ROM unter **Emulator-Spielstände**.
5. Wähle **Exportieren** und behalte die heruntergeladene ZIP-Datei.

Um den Spielstand in einem Browser mit derselben ROM wiederherzustellen, öffne **Einstellungen** → **Spielstände & Speicher**, wähle **Spielstand importieren**, die exportierte ZIP-Datei und **Importieren**. Bestätige, dass ROM-Name und SHA-1 unter **Emulator-Spielstände** erscheinen, und lade dann dieselbe ROM im Emulator. Der Spielstand im Spiel lädt automatisch; für einen Speicherstand wähle **Laden** in der Player-Leiste und dann das Bild des Slots.

Ein Backup ersetzt den Spielstand im Spiel nur, wenn es selbst einen enthält. Enthält es nur Speicherstände, behältst du deinen Spielstand im Spiel. Im Backup fehlende Slots bleiben auf diesem Gerät. Das gilt auch für Konfliktkopien. Beim Import einer Konfliktkopie gewinnt außerdem für jeden auf diesem Gerät belegten Slot der neuere Speicherstand; fehlt eine Zeitangabe, bleibt der Spielstand auf diesem Gerät erhalten.

Mit **Spielstände & Einstellungen exportieren** in **Spielstände & Speicher** sicherst du jedes Spiel (ohne eigene Emulator-Einstellungen heißt die Schaltfläche **Alle Spielstände exportieren**). Die ZIP-Datei enthält eine JSON-Sicherung pro Spiel plus Einstellungen, Steuerung, Überschreibungen und Cheats. Ein Spiel, dessen Spielstand sich nicht exportieren lässt, fehlt darin und wird im Bereich genannt. Importiere die ZIP-Datei, um alles wiederherzustellen; die Seite nennt die Anzahl. Du kannst eine exportierte ZIP- oder JSON-Datei auch auf einer beliebigen Seite ablegen; **Spielstände & Speicher** öffnet sich dann mit der Datei zum Importieren.

## Vollbild und weitere Funktionen

Wähle **Vollbild** in der Player-Leiste, um in den Vollbildmodus zu wechseln, und **Ende**, um ihn zu verlassen. Mit einer Maus schwebt die Leiste über dem Bild und blendet sich nach 3 Sekunden ohne Bewegung aus. Auf iPhone und iPad nutzt die Schaltfläche einen Player über den gesamten sichtbaren Bereich; Safari bietet für diese Inhalte kein Vollbild an. Ein schmaler Player zeigt weniger Schaltflächen; die übrigen Aktionen findest du in **Menü**.

Wähle **Andere ROM wählen**, um das aktuelle Spiel zu ersetzen. Wähle **Stopp** in der Player-Leiste, um das Spiel zu beenden. ROM Weaver speichert deine Stelle und den Spielstand im Spiel und behält die ROM: Mit **Weiter** kehrst du an dieselbe Stelle zurück, mit **Von vorn beginnen** startest du das Spiel neu. Nach dem Neuladen oder Schließen der Seite fügst du dieselbe ROM erneut hinzu, um wieder **Weiter** zu erhalten.

Ein pausiertes Spiel mit mehr als 128 MiB, etwa ein Disc-Image, wird geschlossen, wenn eine andere Aktion beginnt, zum Beispiel Anwenden oder Komprimieren. Es wird auch geschlossen, wenn du auf einer anderen Seite mehr als 1 GiB Dateien auf einmal hinzufügst. Ein Hinweis auf den anderen Seiten warnt, solange ein solches Spiel pausiert ist. ROM Weaver speichert den Spielstand beim Pausieren, aber Fortschritt seit dem letzten Spielstand im Spiel geht verloren; lade das Spiel erneut, um weiterzuspielen.

## Mit einem Freund spielen

Zwei Personen können ein Spiel über das Internet spielen. Das Spiel läuft auf deinem Gerät. Die andere Person sieht es als Video und spielt als Spieler 2, sie braucht also keine ROM. Das ist eine Alpha-Funktion und funktioniert möglicherweise nicht auf jedem Gerät oder in jedem Netzwerk.

1. Öffne **Einstellungen** und schalte **Alpha-Tools aktivieren** ein.
2. Starte ein Spiel für zwei Spieler.
3. Wähle **Menü**. Suche unter **Spielen** nach **Mit einem Freund spielen (Alpha)** und wähle **Einladen**.
4. Sende den Link unter dem Player. Lass die Seite geöffnet und sichtbar: Im Hintergrund pausiert das Spiel.
5. Die andere Person öffnet den Link und wählt **Mitspielen**. Alpha-Tools braucht sie dafür nicht.

Wähle **Teilen beenden**, um die Verbindung zu trennen. Auch ein Neustart oder Stopp des Spiels beendet sie.

Klappt die Verbindung nicht, versucht ein anderes Netzwerk, zum Beispiel WLAN zu Hause. Manche Mobilfunk-, Firmen- und Hotelnetze lassen keine direkte Verbindung zu. Die Seite [Playing with a friend](../../legal/privacy.md#playing-with-a-friend) (Englisch) beschreibt, welche Daten dabei sichtbar sind.

## MSU-1-Audio, Server und Speicher

Der Emulator unterstützt auch MSU-1-Audio-Pakete für Super-Nintendo-Spiele, ROMs aus einem lokalen Ordner (in Chrome, Edge, Brave und anderen Chromium-basierten Browsern; Safari und Firefox blenden **Lokaler Ordner** aus) und von deinem eigenen Server (per HTTPS mit passenden CORS-Headern) sowie Speicherung auf WebDAV-Servern. Diese Funktionen, weitere Einstellungen (wie **Start nach Anwenden prüfen**) und die Fehlerbehebung bei Spielen, die nicht starten (etwa WebGL-2-Hardwarebeschleunigung oder fehlende Unterstützung), beschreibt die [vollständige Anleitung](../../how-to/test-roms-in-browser.md) (auf Englisch).

Bei Speicherproblemen schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder deaktiviere **Emulator-Spielstände auf diesem Gerät speichern** in den **Einstellungen**. Neue Speicherstände und SRAM werden dann nicht gespeichert; vorhandene Spielstände bleiben bis zum Löschen unter **Spielstände & Speicher** erhalten.
