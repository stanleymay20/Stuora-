// Moderation notices: German rendering of the exact database templates; user content unchanged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { noticeText } from '../src/moderation/noticeText.ts';

const reason = 'Spam: dieselbe Anzeige 5× gepostet "Zimmer" <b>';
test('English with a punctuated reason is returned exactly as stored', () => {
  const s = `Your GISMATE account has been suspended. Reason: ${reason}. You can contact GISMATE through the Imprint page to dispute this decision.`;
  assert.equal(noticeText(s, 'en'), s);
});
test('every current template renders in German with the reason and title byte-identical', () => {
  const cases = [
    [`Your GISMATE account has been suspended. Reason: ${reason} You can contact GISMATE through the Imprint page to dispute this decision.`,
     `Dein GISMATE-Konto wurde gesperrt. Begründung: ${reason}. Über die Impressumsseite kannst du GISMATE kontaktieren, um der Entscheidung zu widersprechen.`],
    [`GISMATE moderators removed content you posted. Reason: ${reason} You can contact GISMATE through the Imprint page to dispute this decision.`,
     `Die GISMATE-Moderation hat einen Inhalt von dir entfernt. Begründung: ${reason}. Über die Impressumsseite kannst du GISMATE kontaktieren, um der Entscheidung zu widersprechen.`],
    ['Thank you for your report. Moderators reviewed it and found no violation of the GISMATE rules.',
     'Danke für deine Meldung. Die Moderation hat sie geprüft und keinen Verstoß gegen die GISMATE-Regeln festgestellt.'],
    ['Thank you for your report. Moderators reviewed it and took action.', 'Danke für deine Meldung. Die Moderation hat sie geprüft und Maßnahmen ergriffen.'],
    [`Your GISMATE account suspension was lifted. ${reason}`, `Die Sperre deines GISMATE-Kontos wurde aufgehoben. ${reason}.`],
    [`Your GISMATE account suspension was lifted. ${reason} Listings closed during the suspension stay closed. You can republish each one from your account page.`,
     `Die Sperre deines GISMATE-Kontos wurde aufgehoben. ${reason}. Anzeigen, die während der Sperre geschlossen wurden, bleiben geschlossen. Du kannst jede einzeln auf deiner Kontoseite wieder veröffentlichen.`],
    ['Your GISMATE event "Spieleabend "Catan" & mehr" was approved and is now visible to verified students.',
     'Deine Veranstaltung „Spieleabend "Catan" & mehr“ wurde freigegeben und ist jetzt für verifizierte Studierende sichtbar.'],
    ['Your GISMATE trip "Potsdam" was approved and is now visible to GISMATE members.', 'Dein Ausflug „Potsdam“ wurde freigegeben und ist jetzt für GISMATE-Mitglieder sichtbar.'],
    [`Your GISMATE job "Werkstudent:in" was not approved. Reason: ${reason} Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again.`,
     `Dein Job „Werkstudent:in“ wurde nicht freigegeben. Begründung: ${reason}. Jobs lassen sich nach dem Einreichen nicht bearbeiten: Schließe ihn und veröffentliche einen korrigierten Job, damit er erneut geprüft wird.`],
    [`Your GISMATE event "Quiz" was not approved. Reason: ${reason} You can edit it and it will be reviewed again.`,
     `Deine Veranstaltung „Quiz“ wurde nicht freigegeben. Begründung: ${reason}. Du kannst sie bearbeiten; danach wird sie erneut geprüft.`],
  ];
  for (const [en, de] of cases) {
    const out = noticeText(en, 'de');
    assert.equal(out, de);
    if (en.includes(reason)) assert.ok(out.includes(reason), 'reason unchanged');
  }
});
test('legacy Stuora notices keep their brand; unknown or truncated text is unchanged', () => {
  assert.equal(noticeText('Your Stuora account suspension was lifted. ok', 'de'), 'Die Sperre deines Stuora-Kontos wurde aufgehoben. ok.');
  const truncated = 'Your GISMATE account has been suspended. Reason: ' + 'x'.repeat(1450);
  assert.equal(noticeText(truncated, 'de'), truncated);
  assert.equal(noticeText('Something new from the server', 'de'), 'Something new from the server');
  assert.equal(noticeText('Your Stuora job "Tutor" was approved and is now visible to students.', 'de'), 'Dein Job „Tutor“ wurde freigegeben und ist jetzt für Studierende sichtbar.');
});
test('the database still writes exactly these templates (fails if a migration changes the wording)', async () => {
  const { readFileSync } = await import('node:fs');
  // Current definitions: moderate_report / lift_suspension (security_review_fixes) and review_student_activity (gismate_server_copy).
  const sql = ['20261209170000_security_review_fixes.sql', '20261209130000_gismate_server_copy.sql', '20261221090000_republish_after_suspension.sql']
    .map(f => readFileSync('supabase/migrations/' + f, 'utf8')).join('\n');
  for (const piece of ["'Your GISMATE account has been suspended. Reason: '", "'GISMATE moderators removed content you posted. Reason: '",
    "' You can contact GISMATE through the Imprint page to dispute this decision.'", "'Your GISMATE account suspension was lifted. '",
    "'Thank you for your report. Moderators reviewed it and took action.'", "\" was approved and is now visible to '",
    "' Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again.'",
    "' You can edit it and it will be reviewed again.'",
    "' Listings closed during the suspension stay closed. You can republish each one from your account page.'"]) assert.ok(sql.includes(piece), piece);
});

// U-03: a reason without a full stop ran into the next system sentence ("Reason: spam You can ...").
test('a sentence end is added after an unpunctuated reason, in both languages, reason unchanged', () => {
  const raw = 'Doppelte Anzeige <i>"Zimmer"</i>';
  const en = `Your GISMATE account has been suspended. Reason: ${raw} You can contact GISMATE through the Imprint page to dispute this decision.`;
  assert.equal(noticeText(en, 'en'), `Your GISMATE account has been suspended. Reason: ${raw}. You can contact GISMATE through the Imprint page to dispute this decision.`);
  assert.equal(noticeText(en, 'de'), `Dein GISMATE-Konto wurde gesperrt. Begründung: ${raw}. Über die Impressumsseite kannst du GISMATE kontaktieren, um der Entscheidung zu widersprechen.`);
  const job = `Your GISMATE job "Tutor" was not approved. Reason: ${raw} Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again.`;
  assert.match(noticeText(job, 'en'), /Reason: Doppelte Anzeige <i>"Zimmer"<\/i>\. Jobs cannot/);
  assert.match(noticeText(job, 'de'), /Begründung: Doppelte Anzeige <i>"Zimmer"<\/i>\. Jobs lassen/);
  const lift = `Your GISMATE account suspension was lifted. Reviewed again Listings closed during the suspension stay closed. You can republish each one from your account page.`;
  assert.match(noticeText(lift, 'en'), /lifted\. Reviewed again\. Listings closed/);
  assert.equal(noticeText('Your GISMATE account suspension was lifted. Appeal accepted', 'en'), 'Your GISMATE account suspension was lifted. Appeal accepted.');
});
test('reasons that already end a sentence are not given a second one', () => {
  for (const r of ['Spam.', 'Wirklich?', 'Bitte prüfen!', 'Siehe „Regeln.“', 'Siehe (Regel 3.)', 'Und so weiter…']) {
    const en = `GISMATE moderators removed content you posted. Reason: ${r} You can contact GISMATE through the Imprint page to dispute this decision.`;
    assert.equal(noticeText(en, 'en'), en);
    assert.ok(noticeText(en, 'de').includes(`Begründung: ${r} Über`));
  }
});
test('text that matches no template is still returned exactly as stored', () => {
  for (const s of ['Legacy notice without template', 'Your GISMATE account has been suspended. Reason: x']) {
    assert.equal(noticeText(s, 'en'), s); assert.equal(noticeText(s, 'de'), s);
  }
});
test('trailing whitespace: no second full stop, and the reason keeps its own characters', () => {
  const tail = ' You can contact GISMATE through the Imprint page to dispute this decision.';
  const head = 'Your GISMATE account has been suspended. Reason: ';
  const cases = [['Spam.  ', 'Spam.  '], ['Spam  ', 'Spam.  '], ['Spam\n', 'Spam.\n'], ['Spam.\n', 'Spam.\n'], ['Wirklich?\t', 'Wirklich?\t'], ['   ', '   ']];
  for (const [reason, shown] of cases) {
    assert.equal(noticeText(head + reason + tail, 'en'), head + shown + tail, JSON.stringify(reason));
    assert.ok(noticeText(head + reason + tail, 'de').includes(`Begründung: ${shown} Über`), JSON.stringify(reason));
  }
});
