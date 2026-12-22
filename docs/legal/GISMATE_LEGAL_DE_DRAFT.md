# GISMATE legal pages: German DRAFT translation

> **DRAFT ONLY. Not legally reviewed, not for publication.** Shown in the app when German is selected, with a visible draft warning (`src/legal/de.ts`). Production builds refuse unreviewed legal pages.
> Source: `src/legal/LegalPage.tsx`, compared paragraph by paragraph on 19 December 2026.
> A lawyer must check legal terms, the German statutory references (DSGVO, TDDDG, DDG, MStV, DSA) and the liability clause before any use.
> `${operator.*}` placeholders and `INDEPENDENCE_NOTICE` stay as they are. Paragraphs marked *(nur wenn eingeschaltet)* appear only while that feature is on.

## Datenschutzhinweis (Privacy notice)

**Verantwortlicher:** ${operator.name}, ${operator.address}. E-Mail: ${operator.email}. Datenschutzkontakt: ${operator.privacyContact}.

**Was wir verarbeiten und warum**
- Konto: E-Mail-Adresse und Passwort-Hash, um dein Konto bereitzustellen (Art. 6 Abs. 1 lit. b DSGVO).
- Profil: Anzeigename, Stadt und Kurzbeschreibung. Dein Profil erscheint erst im Verzeichnis, wenn du die Auffindbarkeit einschaltest und bestätigst (Art. 6 Abs. 1 lit. a DSGVO). Es ist dann für angemeldete GISMATE-Mitglieder sichtbar, oder auf Wunsch nur für verifizierte Studierende; du kannst es jederzeit ausschalten.
- Hochschulverifizierung (optional, auf deinen Wunsch, Art. 6 Abs. 1 lit. b DSGVO): die von dir eingegebene Hochschul-E-Mail-Adresse, die zugehörige Hochschule sowie Zeitpunkt der Verifizierung und Ablauf. Wir senden einen Einmalcode an diese Adresse; gespeichert wird nur ein gesalzener Hash des Codes, und Verifizierungsversuche werden nach 30 Tagen gelöscht. Eine verifizierte Adresse wird gespeichert, solange sie aktiv ist, höchstens ein Jahr bis zur Erneuerung, und du kannst sie jederzeit entfernen. Deine Hochschuladresse wird anderen Mitgliedern nie angezeigt. Verwendet wird nur die Tatsache, dass du verifiziert studierst, um Studierendenangebote und Inhalte nur für Studierende freizuschalten.
- Anzeigen, Fotos, gemerkte Einträge, Nachrichten, Gruppen und Gruppenbeiträge, die du erstellst, um den Dienst zu betreiben (Art. 6 Abs. 1 lit. b DSGVO). Anzeigenfotos, die über die Fotoverarbeitung von GISMATE hinzugefügt werden, werden auf unserem Server neu kodiert; Kamera- und Standortmetadaten werden entfernt, bevor jemand sie sehen kann. Fotos, die vor Einführung dieser Verarbeitung hochgeladen wurden, sind unverändert gespeichert; entferne sie und füge sie erneut hinzu, um ihre Metadaten zu entfernen.
- Meldungen, Moderationsentscheidungen, Blockierungen, Zähler zur Begrenzung von Anfragen und Sicherheitsprotokolle, um Mitglieder zu schützen und Missbrauch zu verhindern (Art. 6 Abs. 1 lit. f DSGVO). Die Moderation sieht den gemeldeten Inhalt, nie die meldende Person, und der gemeldeten Person wird nicht mitgeteilt, wer sie gemeldet hat.

**Dienstleister:** Supabase, Inc. betreibt unsere Datenbank, Anmeldung und Dateispeicherung (Server in Frankfurt am Main), ${operator.webHost} stellt die Web-App bereit und ${operator.emailProvider} versendet Konto- und Verifizierungs-E-Mails, jeweils als Auftragsverarbeiter nach Art. 28 DSGVO. 

- **GISMATE Bot** *(nur wenn eingeschaltet)*: Wenn der Bot deine Frage nicht lokal verstehen kann, kann der von dir eingegebene Text von unserem Server an Groq, Inc. (USA) oder, sofern aktiviert und erforderlich, an Cloudflare, Inc. (USA) gesendet werden, um zu erkennen, wonach du suchst. Kontodaten und Nachrichtenverläufe werden nicht automatisch beigefügt; personenbezogene Angaben, die du selbst in die Frage eingibst, können jedoch enthalten sein. Gib keine Namen, E-Mail-Adressen, privaten Nachrichten oder sonstigen personenbezogenen oder sensiblen Informationen ein. Die Ergebnisse stammen immer aus GISMATE selbst. Die Übermittlung stützt sich auf das EU-US Data Privacy Framework oder auf Standardvertragsklauseln.
- **Jobs und Veranstaltungen externer Anbieter** *(nur wenn eingeschaltet)*: Die von dir gewählte Stadt und deine Suchwörter werden von unserem Server, nicht von deinem Gerät, an die eingeschalteten Anbieter gesendet (derzeit Ticketmaster; Adzuna und die Bundesagentur für Arbeit nur, wenn sie nach ihren Bedingungen freigeschaltet sind), um deren öffentliche Einträge anzuzeigen. Jeder Eintrag nennt seinen Anbieter. Details öffnen sich in GISMATE. Merkst du dir ein Ergebnis, wird dessen Anbieter-Kennung auf diesem Gerät unter deinem Konto gespeichert, bis du sie entfernst. Beim Teilen wird der öffentliche Link über den von dir gewählten Dienst gesendet. Externe Links öffnen den Anbieter, dessen Datenschutzhinweise dann gelten.
- **Stadtprüfung** *(nur wenn eingeschaltet, für angemeldete Mitglieder)*: Der eingegebene Stadtname wird zuerst mit Ortsdaten von GeoNames in der eigenen Datenbank von GISMATE abgeglichen; niemand sonst erhält ihn (Ortsdaten © GeoNames, CC BY 4.0). Nur wenn dort nichts gefunden wird, zum Beispiel bei einer Stadt außerhalb Deutschlands, wird der Name von unserem Server an OpenStreetMap Nominatim (OpenStreetMap Foundation, Vereinigtes Königreich) oder, falls nicht verfügbar, an Photon (komoot GmbH, Deutschland) gesendet, das dieselben OpenStreetMap-Daten nutzt. Dein Standort, GPS-Daten oder deine IP-Adresse werden nicht weitergegeben.
- **Verbindungssuche** *(nur wenn eingeschaltet, für angemeldete Mitglieder)*: Start und Ziel, die du absendest, werden von unserem Server, nicht von deinem Gerät, an die VBB Verkehrsverbund Berlin-Brandenburg GmbH, Deutschland, gesendet, um Verbindungen im öffentlichen Verkehr zu finden. Dein Kontoname, deine E-Mail-Adresse und dein Gerätestandort werden der Anfrage nicht automatisch hinzugefügt; eine von dir eingegebene Adresse kann als Start oder Ziel an VBB gesendet werden. Wenn der Cache aktiviert ist, werden nur geeignete Verbindungen zwischen Haltestellen und gefundene Haltestellen ohne Bezug zu deinem Konto zwischengespeichert: Verbindungen können etwa eine Minute, gefundene Haltestellen bis zu einer Woche wiederverwendet werden. Verbindungsergebnisse mit Adressen werden nicht zwischengespeichert; eingegebene Adressen werden nicht im gemeinsamen Cache gespeichert. Abgelaufene Cache-Einträge können bis zur späteren Bereinigung bestehen bleiben.
- **Arbeitgeberprüfung** *(nur wenn eingeschaltet, auf deinen Wunsch, Art. 6 Abs. 1 lit. b DSGVO)*: der rechtliche Name der Organisation und die Domain der Arbeits-E-Mail-Adresse, die du eingibst, die E-Mail-Adresse deines Kontos, der Status der Anfrage und die Entscheidungsdaten. Die Plattformadministration sieht diese Angaben, um zu prüfen, ob du für die Organisation Stellen veröffentlichen darfst. Stellen, die du als geprüfter Arbeitgeber veröffentlichst, sind mit der Anfrage verknüpft. Die Anfrage wird mit deinem Konto gelöscht.

**Speicherdauer:** Deine Daten werden gespeichert, solange dein Konto besteht. Mit der Löschung deines Kontos werden dein Profil, deine Anzeigen, Fotos, gemerkten Einträge, Gruppenmitgliedschaften, Gruppenbeiträge, die von dir gesendeten Nachrichten und deine Meldungen entfernt. Meldungen anderer Studierender zu deinen Inhalten können mit einer Kopie des gemeldeten Textes so lange aufbewahrt werden, wie es zur Bearbeitung von Missbrauch nötig ist. Wird ein Konto gesperrt, bleibt ein nicht umkehrbarer Fingerabdruck seiner E-Mail-Adresse gespeichert, damit sich dieselbe Adresse nicht einfach neu registrieren kann. Kurzlebige Zähler zur Anfragebegrenzung verfallen innerhalb eines Tages.

**Deine Rechte:** Du kannst deine Daten selbst einsehen und herunterladen (Profil → Meine Daten herunterladen), dein Profil berichtigen, die Auffindbarkeit ausschalten und dein Konto löschen (Profil → Konto löschen). Du hast außerdem das Recht auf Einschränkung der Verarbeitung, Widerspruch und Datenübertragbarkeit und kannst eine Einwilligung jederzeit widerrufen, ohne dass die Rechtmäßigkeit der bisherigen Verarbeitung berührt wird. Du kannst dich bei einer Datenschutzaufsichtsbehörde beschweren, zum Beispiel bei ${operator.supervisoryAuthority}.

**Speicherung auf dem Gerät und Cookies:** GISMATE setzt keine Werbe- oder Analyse-Cookies und nutzt keine Tracking-Werkzeuge, daher gibt es keinen Cookie-Banner. Gespeichert wird nur, was für den von dir gewünschten Dienst unbedingt erforderlich ist (§ 25 Abs. 2 Nr. 2 TDDDG): deine Anmeldesitzung, deine gewählte Stadt und Sprache, dein Ankunftsplan, deine Notizen zu Förderangeboten, die von dir gemerkten Ergebnisse von Veranstaltungs- und Jobanbietern und im Web eine Offline-Kopie der eigenen Dateien der App, damit sie ohne Verbindung startet. Nichts davon wird an Dritte weitergegeben. Wenn du dein Konto in der App löschst, werden auch deine Einträge auf diesem Gerät entfernt, nicht aber auf anderen Geräten, die du genutzt hast; lässt sich etwas nicht entfernen, sagt dir das die App.

**Daten herunterladen und löschen:** Unter Profil → Meine Daten herunterladen erhältst du eine maschinenlesbare Kopie (JSON) deines Kontos, Profils, deiner Anzeigen und Fotos, gemerkten Einträge, Unterhaltungen, gesendeten Nachrichten, Gruppen und Beiträge, Meldungen, Blockierungen, Hinweise, Hochschulverifizierungen und -anfragen sowie der von dir gewählten Sichtbarkeit deiner Inhalte (Art. 15 und 20 DSGVO). Du kannst sie bis zu fünfmal am Tag herunterladen. Profil → Konto löschen löscht dein Konto dauerhaft und ohne Wartefrist. Die App bestätigt die Löschung; kann sie das nicht, sagt sie es und du kannst es erneut prüfen lassen. Mit dem Konto werden dein Profil, deine Anzeigen und Fotos, gemerkten Einträge, Gruppenmitgliedschaften und -beiträge, gesendeten Nachrichten, Hochschulverifizierungen und -anfragen sowie deine Meldungen gelöscht. Was gespeichert bleibt, steht unter „Speicherdauer“. Die Löschung kann nicht rückgängig gemacht werden; lade vorher deine Daten herunter, wenn du eine Kopie möchtest.

**Kein Tracking, keine Werbung:** GISMATE nutzt keine Werbe-Tracker und verkauft keine personenbezogenen Daten.

## Nutzungsbedingungen (Terms of use)

**Über GISMATE:** INDEPENDENCE_NOTICE + Hochschulnamen erscheinen in GISMATE nur, um zu beschreiben, mit welchen E-Mail-Domains sich der Studierendenstatus verifizieren lässt; das bedeutet nicht, dass eine Hochschule mit GISMATE zusammenarbeitet.

**Wer GISMATE nutzen darf:** GISMATE steht allen ab 16 Jahren offen. Du musst wahre Angaben machen und dein Passwort geheim halten. Eine Person, ein Konto. Manche Angebote und Bereiche sind für verifizierte Studierende. Verifiziere nur eine Hochschul-E-Mail-Adresse, die dir gehört und die du als Studierende*r nutzen darfst. Die Nutzung fremder Adressen oder das Behalten eines Studierendenstatus, den du nicht mehr hast, kann zum Entzug des Status oder zur Sperrung führen.

**Was du veröffentlichst:** Veröffentliche nur echte Angebote, Jobs, Ausflüge und Veranstaltungen, die du anbieten darfst. Veröffentliche keine verbotenen, rechtswidrigen, diskriminierenden, irreführenden oder gefährlichen Inhalte und belästige keine anderen Mitglieder. Halte dich an die Community-Richtlinien. Du behältst die Rechte an deinen Inhalten und erlaubst GISMATE, sie im Dienst anzuzeigen, solange sie veröffentlicht sind.

**Geschäfte zwischen Mitgliedern:** GISMATE ist an Geschäften zwischen Mitgliedern nicht beteiligt, übernimmt keine Garantie und wickelt keine Zahlungen ab. Zahle nie eine Kaution, bevor du ein Zimmer besichtigt oder die verkaufende Person getroffen hast, und teile niemals Bank- oder Ausweisdokumente in Nachrichten.

**Moderation:** Wir können Inhalte entfernen oder Konten sperren, die gegen diese Bedingungen verstoßen. Du erfährst den Grund in deinen GISMATE-Hinweisen und kannst an die unten genannte Kontaktadresse schreiben, wenn du nicht einverstanden bist.

**Externe Einträge:** Jobs und Veranstaltungen mit Anbieternamen stammen von diesem Anbieter. GISMATE prüft oder garantiert sie nicht; sobald du einem Link folgst, gelten die Bedingungen des Anbieters.

**Haftung** *(Wortlaut besonders anwaltlich prüfen)*: Wir haften unbeschränkt für Vorsatz und grobe Fahrlässigkeit sowie für Schäden aus der Verletzung des Lebens, des Körpers oder der Gesundheit. Bei leichter Fahrlässigkeit haften wir nur für die Verletzung wesentlicher Vertragspflichten und begrenzt auf den typischen, vorhersehbaren Schaden. Gesetzliche Verbraucherrechte bleiben unberührt.

**Kontakt:** ${operator.name}, ${operator.address}, ${operator.email}.

## Impressum (Imprint)

**Anbieter (§ 5 DDG):** ${operator.name}, ${operator.address}. Vertreten durch: ${operator.representative}
**Kontakt:** E-Mail: ${operator.email}
**Unabhängigkeit:** INDEPENDENCE_NOTICE
**Fahrplandaten** *(nur wenn die Verbindungssuche eingeschaltet ist)*: Verbindungen im öffentlichen Verkehr: VBB Verkehrsverbund Berlin-Brandenburg GmbH (vbb.de). Fahrplandaten ohne Gewähr; prüfe deine Verbindung vor der Fahrt beim VBB.
**Register / USt-IdNr. (§ 27a UStG):** nur falls vorhanden (${operator.register}, ${operator.vatId})
**Verantwortlich für den Inhalt (§ 18 Abs. 2 MStV):** ${operator.representative}, ${operator.address}

## Richtlinie zur Hochschulverifizierung (University verification policy)

**Optional und getrennt von deinem Konto:** Alle ab 16 Jahren können GISMATE mit einer privaten oder institutionellen E-Mail-Adresse nutzen. Die Verifizierung einer Hochschul-E-Mail-Adresse ist optional. Sie schaltet Angebote, Bereiche und Beiträge frei, die verifizierten Studierenden vorbehalten sind. Du verifizierst dich in deinem Profil, ohne ein zweites Konto anzulegen.

**So funktioniert es:** Du gibst deine Hochschul-E-Mail-Adresse ein. Steht die Domain der Hochschule auf unserer Liste, senden wir einen achtstelligen Code an diese Adresse. Gibst du den Code innerhalb von 15 Minuten ein, ist nachgewiesen, dass du dort E-Mails empfangen kannst. Pro Code hast du fünf Versuche, und Anfragen sind begrenzt. Eine verifizierte Adresse gilt ein Jahr. Danach verifizierst du dich erneut, um den Studierendenstatus zu behalten. Du kannst eine verifizierte Adresse jederzeit entfernen. Eine Hochschuladresse kann jeweils nur von einem GISMATE-Konto verifiziert werden, und die Anmeldeadresse eines anderen Mitglieds kann nicht als deine verifiziert werden.

**Welche Adressen als Studierendenadressen gelten:** Die Administration pflegt die Liste der Hochschuldomains, nachdem sie die eigenen Angaben jeder Hochschule geprüft hat. Eine Domain, die nur Studierende nutzen, verifiziert den Studierendenstatus. Eine Domain, die Mitarbeitende und Studierende gemeinsam nutzen, belegt nur, dass dir die Adresse gehört; der Studierendenstatus erfordert dort eine spätere manuelle Prüfung, die noch nicht angeboten wird. Eine Domain nur für Mitarbeitende vergibt nie den Studierendenstatus. Fehlt deine Hochschule, kannst du in deinem Profil beantragen, dass sie aufgenommen wird. Ein Antrag ist keine Zusage.

**Deine Pflichten:** Verifiziere nur eine Adresse, die dir gehört und die du als Studierende*r nutzen darfst. Sag uns Bescheid oder entferne die Adresse selbst, wenn du nicht mehr studierst. Die Administration kann eine Verifizierung widerrufen, die irrtümlich oder durch Missbrauch zustande kam; eine widerrufene Adresse kann nicht erneut verifiziert werden. Missbrauch kann außerdem nach den Nutzungsbedingungen zur Sperrung führen.

**Datenschutz:** Deine Hochschuladresse wird anderen Mitgliedern nie angezeigt. Wir speichern die Adresse, die Hochschule und die Verifizierungsdaten, solange die Verifizierung aktiv ist und dein Konto besteht. Codes werden nie gespeichert, nur ein gesalzener Hash, und Verifizierungsversuche werden nach 30 Tagen gelöscht. Dokumente wie Studierendenausweise werden weder angefordert noch angenommen.

## Moderation und Meldungen (Moderation and reporting)

**Melden:** Jede Anzeige, Nachricht, jeder Gruppenbeitrag und jedes Profil hat eine Melden-Schaltfläche. Du kannst auch per E-Mail an die Kontaktadresse im Impressum melden und dabei den Inhalt nennen sowie begründen, warum du ihn für rechtswidrig hältst oder er gegen die Community-Richtlinien verstößt. Für eine Meldung rechtswidriger Inhalte per E-Mail musst du nicht angemeldet sein. Der gemeldeten Person wird nicht mitgeteilt, wer sie gemeldet hat. Die Moderation sieht die Meldung und den gemeldeten Inhalt, nicht die Identität der meldenden Person.

**Prüfung:** Die GISMATE-Moderation prüft Meldungen von Hand, ohne automatisierte Entscheidungen. Jobs, Ausflüge und Veranstaltungen werden vor der Veröffentlichung geprüft. Moderierende können nicht über Meldungen entscheiden oder Beiträge prüfen, an denen sie beteiligt sind. Mögliche Ergebnisse: keine Maßnahme; Entfernung des Inhalts; Sperrung des Kontos. Ein gesperrtes Konto kann nichts veröffentlichen, keine Nachrichten senden und an keinen Aktivitäten teilnehmen, und die E-Mail-Adresse kann während der Sperrung nicht für eine neue Registrierung genutzt werden.

**Begründung und Widerspruch:** Wenn wir gegen deine Inhalte oder dein Konto vorgehen, erhältst du in GISMATE einen Hinweis mit Begründung (Art. 17 DSA). Die meldende Person erfährt das Ergebnis. Du kannst eine Entscheidung anfechten, indem du an die Kontaktadresse im Impressum schreibst; wenn möglich prüft eine andere moderierende Person, und wir teilen dir das Ergebnis mit. Du kannst dich auch an die Gerichte wenden oder, wo verfügbar, an eine außergerichtliche Streitbeilegungsstelle.

**Kontaktstelle für Behörden und Mitglieder:** Zentrale Kontaktstelle nach Art. 11 und 12 DSA: ${operator.email} (Englisch oder Deutsch).

## Community-Richtlinien und Sicherheit (Community guidelines and safety)

- Sei respektvoll. Keine Belästigung, kein Hass, keine Drohungen, keine sexuellen Inhalte mit Personen ohne deren Zustimmung und keine Inhalte, die Menschen wegen ihrer Identität angreifen.
- Sei ehrlich. Veröffentliche nur echte Angebote, die du machen darfst, beschreibe Artikel und Zimmer wahrheitsgemäß und gib dich nie als andere Person, Vermieter*in, Arbeitgeber oder Hochschule aus.
- Bleib sicher. Keine illegalen Waren oder Dienstleistungen, Waffen, Drogen, Fälschungen und keine Zahlungsaufforderungen außerhalb einer sicheren, nachvollziehbaren Zahlungsart. Jobs müssen eine echte Vergütung nennen und dürfen von Bewerbenden kein Geld verlangen.
- Achte die Privatsphäre. Veröffentliche keine personenbezogenen Daten, Adressen, Ausweisdokumente oder Fotos anderer ohne deren Erlaubnis.
- Bereiche nur für Studierende sind für verifizierte Studierende. Teile ihre Inhalte nicht außerhalb.
- Verstöße können zur Entfernung von Inhalten, zum Verlust des Studierendenstatus oder zur Sperrung führen. Jede Entscheidung kommt mit einer Begründung, auf die du antworten kannst.

**Melde alles, was sich falsch anfühlt:** Meldungen gehen an die GISMATE-Moderation; der gemeldeten Person wird nicht mitgeteilt, wer sie gemeldet hat. In einer Unterhaltung zu zweit kann sie es trotzdem ahnen, blockiere sie also zusätzlich, wenn du dich unsicher fühlst.
**Jemanden blockieren:** Wähle in einer Unterhaltung „Blockieren“, damit dich diese Person nicht mehr kontaktieren kann. Du kannst die Blockierung später in derselben Unterhaltung aufheben.
**Häufige Betrugsmaschen:** Aufforderungen, vor einer Besichtigung eine Kaution zu zahlen, sofort in eine andere App zu wechseln, Ausweisdokumente zu schicken oder per Geschenkkarte zu bezahlen, sind Warnzeichen. Melde sie.
**Notfälle:** Wenn du oder jemand anderes in unmittelbarer Gefahr ist, ruf 112 an.
