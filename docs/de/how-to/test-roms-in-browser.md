# ROMs im Browser spielen und testen

Spiele lokale ROMs und gepatchte Spiele im Browser mit dem Emulator von rom-weaver, ohne Uploads oder Konto. Spielstände bleiben in deinem Browser.

<!-- START doctoc -->
## Table of contents

- [Unterstützte Systeme](#unterst%C3%BCtzte-systeme)
- [ROM laden](#rom-laden)
- [Gespielte ROMs testen](#gespielte-roms-testen)
- [Spielstände und Speichern](#spielst%C3%A4nde-und-speichern)
- [Spielstände exportieren und wiederherstellen](#spielst%C3%A4nde-exportieren-und-wiederherstellen)
- [Vollbild und weitere Funktionen](#vollbild-und-weitere-funktionen)
- [MSU-1-Audio, Server und Speicher](#msu-1-audio-server-und-speicher)

<!-- END doctoc -->

## Unterstützte Systeme

Der Browser-Emulator läuft über EmulatorJS und spielt Spiele für diese Systeme:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube und Wii.
- Sega: Master System, Game Gear, Mega Drive, 32X und Saturn.
- Atari: 2600, 7800 und Lynx.
- NEC: PC Engine, TurboGrafx-16 und SuperGrafx.
- SNK: Neo Geo Pocket und Neo Geo Pocket Color.
- Bandai: WonderSwan und WonderSwan Color.
- Sony: PlayStation, PlayStation 2 und PSP.

Für Dreamcast oder Sega CD brauchst du einen Emulator für diese Plattform. Dass rom-weaver eine ROM umwandelt, patcht oder identifiziert, heißt nicht, dass der Browser-Player sie unterstützt. Die genauen Plattform- und Kernlimits listet die [Browser-Emulator-Unterstützung](../../reference/formats.md#browser-emulator-support) (auf Englisch).

## ROM laden

1. Öffne den [ROM-Emulator](https://rom-weaver.com/rom-emulator).
2. Lege eine ROM auf **Load a game** ab oder wähle den Bereich aus, um eine Datei zu wählen.
3. Wenn der Player **START GAME** zeigt, wähle den Eintrag. Auf Touch-Geräten kann dieser Tipp nötig sein, bevor die Wiedergabe beginnt.
4. Nutze die Steuerleiste unter dem Spiel oder auf Touch-Geräten darüber. **Menü** pausiert das Spiel und öffnet sich daneben. Wähle **Weiter** oder erneut **Menü**, um zurückzukehren.

Das Menü enthält die Bereiche **Spielen**, **Speicherstände**, **Spielstand**, **Bild**, **Aufnahme**, **Steuerung**, **Cheats** und **Core-Optionen**. Ein schmaler Player wählt den Bereich aus einer Liste. Über die Suche findest du Einstellungen in allen Bereichen.

Das Spiel pausiert mit Ton, wenn du zu einer anderen App oder einem anderen Tab wechselst oder den Bildschirm sperrst, und läuft weiter, wenn du zurückkehrst.

Du kannst auch ein ZIP- oder 7z-Archiv hinzufügen. Enthält das Archiv mehrere ROMs, wähle eine zum Spielen aus. Eine Disc-Beschreibungsdatei und ihre Tracks zählen als eine Auswahl. Eine PlayStation-, Mega-Drive- oder Genesis-CHD startet ohne Extraktion, ebenso eine PlayStation-2-CHD. Eine CHD, die als Sega CD oder Mega-CD erkannt wird, hat keinen enthaltenen Kern und läuft nicht.

Wenn du eine Übungsdatei brauchst, öffne den [geführten ROM-Emulator](https://rom-weaver.com/rom-emulator?guide=play). Er lädt eine winzige Homebrew-NES-ROM aus diesem Projekt.

## Gespielte ROMs testen

Um zu prüfen, ob ein Patch funktioniert, sende das Anwenden-Ergebnis direkt an den Browser-Player:

1. Lade deine ROM und die Patches auf der [Anwenden-Seite](https://rom-weaver.com/apply-rom-patches).
2. Öffne unter **Optionen** bei **Emulator nach dem Anwenden öffnen** die Auswahl und behalte **Mit Schaltfläche** (oder wähle **Automatisch**), dann wende die Patches an.
3. Wähle nach Abschluss von Anwenden **Spielen**. Ist die Schaltfläche deaktiviert, weil die Plattform nicht getestet werden kann, nutze einen anderen Emulator oder die Zielhardware.
4. Spiele weit genug, um den gepatchten Inhalt zu prüfen.
5. Kehre zu Anwenden zurück und lade das Ergebnis herunter, falls du es noch nicht heruntergeladen hast.

Ein Emulatortest beweist nicht, dass jeder Teil eines Patches funktioniert. Behalte die saubere Original-ROM und teste wichtige Stellen nach Möglichkeit auf der Zielhardware. Bestätige den genauen Dump mit [Prüfsumme berechnen](../../how-to/checksum-roms-browser.md) oder [Identifizieren](../../how-to/identify-roms-browser.md) (beide auf Englisch); erfolgreiches Spielen beweist die Prüfsumme nicht.

## Spielstände und Speichern

**Sichern** in der Player-Leiste speichert einen Speicherstand im nächsten freien Slot. Sind alle neun Slots belegt, ersetzt **Sichern** den umrandeten Slot. Wähle **Laden**, um die Slots als Bilder zu sehen, und wähle ein Bild, um dorthin zurückzukehren. Mit **Rückgängig** nimmst du einen Speicher-, Lade- oder Löschvorgang zurück. Eine Meldung mit **Rückgängig** bleibt, bis du sie schließt, etwas anderes tust, das sich rückgängig machen lässt, oder den Slot überschreibst, den sie wiederherstellt. **Rückgängig** nach dem Laden oder einem Neustart verwirft den Fortschritt seitdem.

Mit rom-weaver 0.30.0 wurden der Emulator und die Kerne für alle Systeme ausgetauscht. Ein Speicherstand aus einer älteren Version lässt sich daher möglicherweise nicht richtig laden. Davon sind Spielstände, die du im Spiel selbst gespeichert hast, nicht betroffen.

Unter **Speicherstände** kannst du den Namen eines Slots wählen, um ihn zu ersetzen, herunterzuladen oder zu löschen. **Als Nächstes hier** legt fest, wohin der nächste Speichervorgang schreibt. Der Eintrag **Wo du gestoppt hast** hält die Stelle, die zuletzt mit **Stopp** gesichert wurde. Mit **Speicherstand-Datei laden** lädst du einen heruntergeladenen Stand. Die Hotkeys des Emulators nutzen dieselben Slots.

Der Spielstand des Spiels (SRAM) wird beim Spielen gespeichert. Unter **Spielstand** siehst du die letzten Spielstände und kannst einen älteren wählen, um von dort neu zu starten. **Aufbewahrte Spielstände** legt fest, wie viele Einträge die Liste behält (3, 5, 10 oder 20). Dort kannst du auch eine Spielstanddatei exportieren oder importieren. PlayStation 2, PSP, GameCube, Wii und Nintendo 3DS speichern auf eine gemeinsame Speicherkarte oder in Ordner und haben keine solche Liste.

Speicherstände und SRAM bleiben in diesem Browser. Jeder Spielstand nutzt den SHA-1 der ROM als Kennung; deshalb findet dieselbe ROM ihren Spielstand auch nach dem Umbenennen der Datei. Auch eine PlayStation-, Saturn- oder GameCube-Disc findet ihren Spielstand nach dem Komprimieren oder Extrahieren, etwa von BIN zu CHD oder von ISO zu RVZ. Die [Browser-Speicher-IDs](../../reference/formats.md#browser-save-ids) (auf Englisch) listen die Formate auf, die sich einen Spielstand teilen.

## Spielstände exportieren und wiederherstellen

Exportiere einen Spielstand, bevor du Browserdaten löschst oder zu einem anderen Browser wechselst. Nintendo 3DS speichert Spielstände in Ordnern, daher erscheinen sie nicht unter **Emulator-Spielstände**.

1. Lade die ROM auf der [ROM-Emulator-Seite](https://rom-weaver.com/rom-emulator).
2. Erstelle einen Speicherstand über die Player-Leiste oder speichere im Spiel.
3. Öffne **Einstellungen** und wähle **Spielstände & Speicher**. Auf einem Telefon öffne **Menü** → **Speicher**.
4. Finde die ROM unter **Emulator-Spielstände**.
5. Wähle **Exportieren** und behalte die heruntergeladene ZIP-Datei.

Um den Spielstand in einem Browser mit derselben ROM wiederherzustellen, öffne **Einstellungen** → **Spielstände & Speicher**, wähle **Spielstand importieren**, die exportierte ZIP-Datei und **Importieren**. Bestätige, dass ROM-Name und SHA-1 unter **Emulator-Spielstände** erscheinen, und lade dann dieselbe ROM im Emulator. Der Spielstand des Spiels lädt automatisch; für einen Speicherstand wähle **Laden** in der Player-Leiste und dann das Bild des Slots.

Ein Backup ersetzt den Spielstand nur, wenn es selbst einen enthält. Nicht enthaltene Slots bleiben auf diesem Gerät. Das gilt auch für Konfliktkopien. Beim Import einer Konfliktkopie gilt außerdem für jeden belegten Slot der neuere Speicherstand. Fehlt eine der beiden Zeitangaben, bleibt der Speicherstand auf diesem Gerät erhalten.

Mit **Alle Spielstände exportieren** in **Spielstände & Speicher** sicherst du jeden Spielstand. Behalte die ZIP-Datei getrennt von Browserdaten. Sie enthält eine JSON-Sicherung pro Spiel. Ein Spiel, dessen Spielstand sich nicht exportieren lässt, fehlt darin und wird im Bereich genannt. Importiere die ZIP-Datei, um alle enthaltenen Spielstände wiederherzustellen; die Seite nennt die Anzahl der importierten Sicherungen. Du kannst eine exportierte ZIP- oder JSON-Datei auch auf einer beliebigen Seite ablegen; **Spielstände & Speicher** öffnet sich dann mit der Datei zum Importieren.

## Vollbild und weitere Funktionen

Wähle **Vollbild** in der Player-Leiste, um in den Vollbildmodus zu wechseln, und **Ende**, um ihn zu verlassen. Mit einer Maus schwebt die Leiste über dem Bild und blendet sich nach 3 Sekunden ohne Bewegung aus. Auf iPhone und iPad nutzt die Schaltfläche einen Player über den gesamten sichtbaren Bereich; Safari bietet für diese Inhalte kein Vollbild an. Ein schmaler Player zeigt weniger Schaltflächen; die übrigen Aktionen findest du in **Menü**.

Wähle **Andere ROM wählen**, um das aktuelle Spiel zu ersetzen. Wähle **Stopp** in der Player-Leiste, um das Spiel zu beenden. rom-weaver speichert deine Stelle und den Spielstand des Spiels und behält die ROM: Mit **Weiter** kehrst du an dieselbe Stelle zurück, mit **Von vorn beginnen** startest du das Spiel neu. Nach dem Neuladen oder Schließen der Seite fügst du dieselbe ROM erneut hinzu, um wieder **Weiter** zu erhalten.

Ein pausiertes Spiel mit mehr als 128 MiB, etwa ein Disc-Image, wird geschlossen, wenn eine andere Aktion beginnt, zum Beispiel Anwenden oder Komprimieren. Es wird auch geschlossen, wenn du auf einer anderen Seite mehr als 1 GiB Dateien auf einmal hinzufügst. Ein Hinweis auf den anderen Seiten warnt, solange ein solches Spiel pausiert ist. Der Spielstand des Spiels bleibt erhalten, Fortschritt seit der letzten Speicherung geht jedoch verloren; lade das Spiel erneut, um weiterzuspielen.

## MSU-1-Audio, Server und Speicher

Der Emulator unterstützt auch MSU-1-Audio-Pakete für Super-Nintendo-Spiele, ROMs aus einem lokalen Ordner und von deinem eigenen Server sowie Speicherung auf WebDAV-Servern. Diese Funktionen, weitere Einstellungen und die Fehlerbehebung bei Spielen, die nicht starten, beschreibt die [vollständige Anleitung](../../how-to/test-roms-in-browser.md) (auf Englisch).

Bei Speicherproblemen schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder deaktiviere **Emulator-Spielstände auf diesem Gerät speichern** in den **Einstellungen**. Neue Speicherstände und SRAM werden dann nicht gespeichert; vorhandene Spielstände bleiben bis zum Löschen unter **Spielstände & Speicher** erhalten.
