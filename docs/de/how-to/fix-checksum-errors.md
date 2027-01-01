# Prüfsummenfehler einer ROM beheben

Behebe Prüfsummenfehler beim Patchen, wenn deine ROM nicht genau der Version oder dem Dateiformat entspricht, die der Patch erwartet.

Typische Ursachen sind die falsche Revision – etwa v1.0 statt v1.1 (wie bei Pokémon Feuerrot) – oder ein zusätzlicher Kopier-Header (512 Bytes von alten Kartuschen-Auslesegeräten). Diese Anleitung hilft bei `Source ROM checksum mismatch` (RomPatcher.js), `target window checksum mismatch` (xdelta) oder **Dieser Patch braucht eine andere ROM** in rom-weaver.

Finde die Ursache und wähle dann die richtige ROM. **Trotzdem patchen** umgeht die Prüfung; es repariert die ROM nicht.

<!-- START doctoc -->
## Table of contents

- [Was bedeutet die Warnung?](#was-bedeutet-die-warnung)
- [Die ROM finden, die der Patch erwartet](#die-rom-finden-die-der-patch-erwartet)
- [Welche Warnungen kannst du ignorieren?](#welche-warnungen-kannst-du-ignorieren)
- [Diese Ursachen der Reihe nach prüfen](#diese-ursachen-der-reihe-nach-pr%C3%BCfen)
- [Falsche Region oder Revision](#falsche-region-oder-revision)
- [Falsche Datei im Archiv](#falsche-datei-im-archiv)
- [Unterschiede beim Cartridge-Header](#unterschiede-beim-cartridge-header)
- [Nintendo-64-Byte-Reihenfolge](#nintendo-64-byte-reihenfolge)
- [Falsche Patch-Reihenfolge](#falsche-patch-reihenfolge)
- [Bereits geänderte Dateien](#bereits-ge%C3%A4nderte-dateien)

<!-- END doctoc -->

## Was bedeutet die Warnung?

Anwenden meldet **Dieser Patch braucht eine andere ROM** und nennt die benötigte ROM, wenn sie in der Datenbank steht. Andere Patcher formulieren es anders: RomPatcher.js zeigt `Source ROM checksum mismatch`, xdelta3 zeigt `target window checksum mismatch`. Meist ist die falsche Ausgangsdatei gemeint.

Der Inhalt deiner ROM stimmt nicht mit der vom Patch erwarteten Datei überein. Achte darauf, denselben Prüfsummen-Typ (wie CRC32, MD5 oder SHA-1) in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) zu vergleichen. BPS- und UPS-Patches tragen Prüfwerte in sich; bei IPS nutzt du die Notizen des Autors. [Prüfsummen und Dateinamen](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (auf Englisch) erklärt warum.

## Die ROM finden, die der Patch erwartet

Ein BPS- oder UPS-Patch speichert die CRC32 der ROM, aus der er erstellt wurde. Suche diesen Wert nach, um herauszufinden, welche Version du brauchst.

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches) und füge deine ROM und den Patch hinzu.
2. Öffne **Eigenschaften** auf der ROM-Karte oder **Eingabe** unter **Eigenschaften** auf der Patch-Karte. Vergleiche die **Erwartet**-CRC32 mit der **Berechnet**-CRC32 deiner ROM.
3. Öffne eine frische [Identifizieren-Seite](https://rom-weaver.com/identify-rom).
4. Füge die erwartete CRC32 in **Per Prüfsumme oder Spielnamen identifizieren** ein und wähle die Version aus.
5. Kehre zu [Anwenden](https://rom-weaver.com/apply-rom-patches) zurück, wähle **Andere ROM wählen** auf der Patch-Karte und wähle deine eigene Kopie dieser Version aus. Sie ersetzt die falsche ROM.

Beispielsweise nennt Identifizieren CRC32 `DD88761C` als `Pokemon - Fire Red Version (U) (V1.0) [!]` und `84EE4776` als `Pokemon - Fire Red Version (U) (V1.1) [!]`. Ein Patch für die eine Version scheitert an der anderen.

Bei IPS, xdelta und anderen Formaten nimmst du die erwartete Prüfsumme aus den Notizen des Autors. [ROM-Prüfsummen suchen](../../how-to/search-rom-checksums-browser.md) (auf Englisch) behandelt die Suche nach CRC32, MD5 oder SHA-1.

<a id="welche-meldungen-sind-streng"></a>

## Welche Warnungen kannst du ignorieren?

Öffne **Eigenschaften** auf der ROM- und Patch-Karte. Einen anderen Dateinamen kannst du ignorieren, wenn Dateigröße und Prüfsummen übereinstimmen. Eine abweichende Größe oder Prüfsumme bedeutet, dass die Datei selbst anders ist.

Anwenden stoppt bei einer Abweichung, solange **Nur ROMs mit passender Prüfsumme patchen** in den **Einstellungen** aktiv ist (standardmäßig eingeschaltet). Um einmal trotzdem zu patchen, wähle **Trotzdem patchen** auf der Karte und bestätige. Schalte **Immer trotzdem patchen, bei jedem Patch. Du kannst das in den Einstellungen ändern.** in diesem Dialog ein, um die Einstellung auszuschalten.

## Diese Ursachen der Reihe nach prüfen

1. Prüfe die Notizen des Autors: Region, Revision, ob ein Kopier-Header nötig ist, Prüfsummen-Typ (CRC32, MD5 oder SHA-1), Disc-Format und Patch-Reihenfolge.
2. Starte mit einer sauberen, unmodifizierten Kopie des Spiels. Nutze [Identifizieren](https://rom-weaver.com/identify-rom), wenn du nicht sicher bist, welche Version du hast.
3. Vergleiche die Prüfsumme der ROM oder des Disc-Tracks innerhalb einer `.zip`-, `.rvz`- oder `.chd`-Datei, nicht die der Archivdatei selbst.
4. Prüfe die Ursachen unten der Reihe nach und ändere jeweils nur eine Sache.

## Falsche Region oder Revision

Verwende die dokumentierte Version. Ähnliche Dateinamen oder Titelbildschirme beweisen nicht, dass die Bytes über Regionen oder Revisionen hinweg gleich sind.

## Falsche Datei im Archiv

Wechsle zu **Detailliert** und öffne dann **Dateien** auf der ROM-Karte, um zu sehen, welche Datei in deinem Archiv ausgewählt wurde. Um eine andere ROM oder einen anderen Track zu wählen (nicht einfach die größte `.bin`-Datei), entferne das Archiv, füge es erneut hinzu und wähle bei der Abfrage den richtigen Eintrag. Behalte `.cue`- oder `.gdi`-Dateien zusammen mit allen zugehörigen Track-Dateien.

## Unterschiede beim Cartridge-Header

Ein Kopier-Header (zusätzliche 512 Bytes am Anfang, die von alten Kartuschen-Sicherungsgeräten hinzugefügt wurden) verschiebt jede Byte-Position und verändert die Prüfsumme. Behalte die automatische Wahl unter **ROM-Header** auf der Patch-Karte bei, sofern der Autor nichts anderes sagt. Nutze **Ausgabe-Header** unter **Anwenden** → **Optionen**, um zu steuern, ob die heruntergeladene ROM diesen Header behält oder entfernt. Eingabebehandlung und Ausgabe-Header sind getrennte Entscheidungen.

## Nintendo-64-Byte-Reihenfolge

`.z64`-, `.v64`- und `.n64`-Dateien nutzen häufig unterschiedliche Byte-Reihenfolgen (Arten, wie N64-Ausleseprogramme dieselben Spieldaten anordnen). Die automatische Behandlung probiert die zur Prüfsumme passende Byte-Reihenfolge und stellt beim Speichern die Reihenfolge deiner Eingabe wieder her. Eine Dateiendung allein beweist die Byte-Reihenfolge nicht.

## Falsche Patch-Reihenfolge

Wenn der erste Patch besteht, aber der nächste scheitert, prüfe **Angewendet auf** und **Eigenschaften** bei jedem Patch. Ein abhängiger Patch muss dem erwarteten Ergebnis folgen; **Original-ROM** liest die saubere Quelle. Stelle die Reihenfolge und die erforderlichen Schalter des Autors wieder her. Nutze nur getestete optionale Kombinationen.

## Bereits geänderte Dateien

Kehre zu einer unmodifizierten Kopie des Spiels zurück, sofern der Autor nicht sagt, dass du auf einem früheren Patch aufbauen sollst. Bereits gepatchte Dateien, mit Trainern veränderte Dumps, gekürzte Dateien (bei denen leere Füllbereiche entfernt wurden) oder bearbeitete Kopien können noch starten, haben aber abweichende Bytes. Lies deine Spielkopie bei Bedarf erneut aus.

Sobald die Prüfungen übereinstimmen, kehre zu [Anwenden](https://rom-weaver.com/apply-rom-patches) zurück. Siehe [warum das Erzwingen trotz Abweichung riskant ist](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) oder [CLI-Validierung](../../how-to/cli-apply.md#check-patches-without-writing-anything) (beide auf Englisch) für weitere Diagnosen.
