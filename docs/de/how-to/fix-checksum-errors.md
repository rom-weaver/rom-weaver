# Prüfsummenfehler einer ROM beheben

Ein Prüfsummenfehler bedeutet, dass deine ROM nicht die erwartete Datei ist: meist eine falsche Region oder Revision, ein Header oder eine gepatchte Kopie.

<!-- START doctoc -->
## Table of contents

- [Was bedeutet die Warnung?](#was-bedeutet-die-warnung)
- [Die ROM finden, die der Patch erwartet](#die-rom-finden-die-der-patch-erwartet)
- [Welche Meldungen sind streng?](#welche-meldungen-sind-streng)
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

Die geprüften Bytes unterscheiden sich von der erwarteten Datei. Vergleiche denselben Algorithmus mit [Prüfsumme berechnen](https://rom-weaver.com/file-checksum). BPS und UPS enthalten Prüfwerte; bei IPS nutzt du die Notizen des Autors. [Prüfsummen und Dateinamen](../../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) (auf Englisch) erklärt die Beweislage.

## Die ROM finden, die der Patch erwartet

Ein BPS- oder UPS-Patch speichert die CRC32 der ROM, aus der er erstellt wurde. Suche diesen Wert nach, um die benötigte Version zu finden.

1. Öffne [Anwenden](https://rom-weaver.com/apply-rom-patches) und füge deine ROM und den Patch hinzu.
2. Öffne **Prüfungen** auf der ROM-Karte oder **Eingabe** unter **Prüfungen** auf der Patch-Karte. Vergleiche die **Erwartet**-CRC32 mit der **Berechnet**-CRC32 deiner ROM.
3. Öffne eine frische [Identifizieren-Seite](https://rom-weaver.com/identify-rom).
4. Füge die erwartete CRC32 unter **Per Prüfsumme oder Spielnamen identifizieren** ein und wähle die Version aus.
5. Kehre zu [Anwenden](https://rom-weaver.com/apply-rom-patches) zurück, wähle **Andere ROM wählen** auf der Patch-Karte und deine eigene Kopie dieser Version aus. Sie ersetzt die falsche ROM.

Beispielsweise nennt Identifizieren CRC32 `DD88761C` als `Pokemon - Fire Red Version (U) (V1.0) [!]` und `84EE4776` als `Pokemon - Fire Red Version (U) (V1.1) [!]`. Ein Patch für die eine Version scheitert an der anderen.

Bei IPS, xdelta und anderen Formaten nimmst du die erwartete Prüfsumme aus den Notizen des Autors. [ROM-Prüfsummen suchen](../../how-to/search-rom-checksums-browser.md) (auf Englisch) behandelt die Suche nach CRC32, MD5 oder SHA-1.

## Welche Meldungen sind streng?

Öffne **Prüfungen** auf den Karten. Ein anderer Dateiname ist ein Hinweis, wenn Größe und Prüfsummen übereinstimmen. Eine abweichende Größe oder Prüfsumme muss untersucht werden.

Anwenden stoppt bei einer Abweichung, solange **Nur ROMs mit passender Prüfsumme patchen** in den **Einstellungen** aktiv ist, was standardmäßig der Fall ist. Um einmal trotzdem zu patchen, wähle **Trotzdem patchen** auf der Karte und bestätige. **Immer trotzdem patchen, bei jedem Patch** in dieser Bestätigung schaltet die Einstellung aus.

## Diese Ursachen der Reihe nach prüfen

1. Bestätige Region, Revision, Header-Zustand, Prüfsummenalgorithmus, Disc-Layout und Patch-Reihenfolge des Autors. Frage nach fehlenden Angaben.
2. Wähle eine saubere Original-ROM. Nutze [Identifizieren](https://rom-weaver.com/identify-rom) für eine unbekannte Quelle.
3. Vergleiche Prüfsummen der extrahierten ROM oder Tracks, nicht die Hashes der ZIP-, RVZ- oder CHD-Container.
4. Prüfe die passende Ursache unten; ändere jeweils nur eine Sache.

## Falsche Region oder Revision

Verwende die dokumentierte Version. Ähnliche Dateinamen oder Titelbildschirme beweisen nicht, dass die Bytes über Regionen oder Revisionen hinweg gleich sind.

## Falsche Datei im Archiv

Wechsle zu **Detailliert** und öffne dann **Dateien** auf der ROM-Karte. Wähle die erwartete ROM oder den erwarteten Track, nicht einfach die größte BIN-Datei. Behalte CUE- oder GDI-Dateien und zugehörige Tracks zusammen. Entferne das Archiv und füge es erneut hinzu, um eine Auswahl zu korrigieren.

## Unterschiede beim Cartridge-Header

Ein Kopier-Header, oft 512 Bytes, verschiebt Offsets und Prüfsummen. Behalte die automatische Behandlung bei, sofern nichts anderes angegeben ist. Prüfe am Patch die Header-Steuerung und **Ausgabe-Header** unter **Anwenden** → **Optionen** für den Download. rom-weaver prüft Versionen mit und ohne Header, wenn die Patch-Hinweise das erlauben. Die Eingabebehandlung und der Header der heruntergeladenen Ausgabe sind getrennte Entscheidungen.

## Nintendo-64-Byte-Reihenfolge

`.z64`, `.v64` und `.n64` nutzen häufig unterschiedliche Byte-Reihenfolgen. Die automatische Behandlung versucht die durch die Prüfsumme nachgewiesene Reihenfolge und stellt bei der Ausgabe die Eingabereihenfolge wieder her. Endungen allein sind kein Beweis.

## Falsche Patch-Reihenfolge

Wenn der erste Patch besteht, aber der nächste scheitert, prüfe **Angewendet auf** und **Prüfungen** bei jedem Patch. Ein abhängiger Patch muss dem erwarteten Ergebnis folgen; **Original-ROM** liest die saubere Quelle. Stelle die Reihenfolge und die erforderlichen Schalter des Autors wieder her. Nutze nur getestete optionale Kombinationen.

## Bereits geänderte Dateien

Kehre zur sauberen Kopie zurück, sofern die Version nicht ausdrücklich eine inkrementelle Eingabe verlangt. Gepatchte, getrainte, gekürzte oder bearbeitete Dateien können noch starten, aber falsche Bytes enthalten. Wiederhole bei Bedarf deinen legalen Dumping-Prozess.

Sobald die Prüfungen übereinstimmen, kehre zu [Anwenden](https://rom-weaver.com/apply-rom-patches) zurück. Siehe [warum das Erzwingen trotz Abweichung riskant ist](../../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) oder [CLI-Validierung](../../how-to/cli-apply.md#check-patches-without-writing-anything) (beide auf Englisch) für weitere Diagnosen.
