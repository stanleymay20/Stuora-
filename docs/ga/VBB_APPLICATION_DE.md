# VBB-Produktivzugang: fertiger Antragstext (19. Dezember 2026)

**Nicht abgeschickt.** Formular: https://unternehmen.vbb.de/digitale-services/api/zugang-produktivsystem/ · Absenden kann nur der Inhaber. Damit werden Bedingungen angenommen: **vorher lesen.**

| Feld | Text zum Einfügen |
|---|---|
| Name / Firma | *dein vollständiger rechtlicher Name, wie im Impressum* |
| E-Mail | *eine Adresse, die du täglich liest* |
| Aktuelle ID | *aus der VBB-E-Mail vom 11. Dezember selbst einfügen. Nicht in Chat oder Repository* |
| Datenstand | Live-Auskunft über die VBB-API. Es wird keine lokale Kopie der Fahrplandaten gehalten. Antworten werden höchstens 60 Sekunden, Haltestellennamen höchstens 7 Tage zwischengespeichert. |
| Ausfallzeiten | GISMATE ist kein kritischer Dienst. Bei Ausfall oder Wartung zeigt die Anwendung einen Hinweis und verweist auf die offizielle VBB-Fahrinfo. Nach wiederholten Fehlern pausiert sie Anfragen automatisch. |
| Anfragevolumen | Öffentliche Anwendung (Stufe „Öffentliche Anwendungen“). Dienste: location.name und trip. Geschätzt, nicht gemessen: in der Testphase bis zu 120 Haltestellensuchen und 60 Verbindungssuchen am Tag (15 Personen, je 4 Suchen). Haltestellen und Antworten werden zwischengespeichert; bei einer Ablehnung durch das Limit pausieren alle Anfragen 10 Minuten. |
| Datenquelle | „VBB Verkehrsverbund Berlin-Brandenburg GmbH“ mit Link auf vbb.de an jedem Ergebnis und im Impressum. |

**Kurzbeschreibung, falls gefragt:** GISMATE ist eine kostenlose, unabhängige Plattform für das Studierendenleben in Deutschland. Angemeldete Mitglieder können von Anzeigen und Veranstaltungen aus Verbindungen im VBB-Gebiet suchen. Der Zugangsschlüssel liegt ausschließlich auf dem Server.

**Vorher per E-Mail klären (api@vbb.de):** „Welche Angaben erwarten Sie in den Feldern Datenstand und Datenquelle? Dürfen wir Haltestellennamen und -nummern bis zu sieben Tage zwischenspeichern?“ Die Limits stehen in der Dokumentation.

## Before you submit
- [ ] Migration and function on staging; journey tests passed there. VBB asks for a stable application
- [ ] `VBB_CACHE_HMAC_SECRET` set, log says `transitCache: on`
- [ ] Legal name and Imprint facts final
- [ ] Terms on the form read; anything about fees, branding or caching noted
- [ ] If caching is not allowed: leave the secret unset. Searches still work

**One search** is at most two stop lookups and one journey query. VBB counts each service separately; see VBB-01 in [VBB_PRODUCTION](VBB_PRODUCTION.md).
