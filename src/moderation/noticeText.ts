// Moderation notices are written by the database as one English sentence that embeds the
// student's own title and the moderator's reason (see 20261209130000_gismate_server_copy.sql).
// This recognises those exact templates and renders them in German, carrying the embedded
// title and reason through unchanged. Anything else (unknown, legacy or truncated text) is
// returned exactly as stored. A structured notice (template + parameters) needs a migration;
// see docs/GISMATE_LOCALISATION_STATUS.md.
type Rule = [RegExp, (m: RegExpMatchArray) => string];

// U-03: the database joins the moderator's reason straight onto the next system sentence, so a
// reason typed without a full stop reads "Reason: spam You can contact ...". The reason itself is
// kept byte-identical; only a sentence end is added after it when it has none. Stored text is not
// changed (that needs a migration), so this applies in both languages at render time.
const ENDED = /[.!?\u2026]["'\u201C\u201D\u2019)\]]*$/;
// Trailing whitespace (spaces, newlines) is ignored when looking for a sentence end and kept as
// typed: "spam  " becomes "spam.  ", "spam.  " stays as it is.
export const endSentence = (reason: string) => {
  const body = reason.replace(/\s+$/, '');
  return body === '' || ENDED.test(body) ? reason : `${body}.${reason.slice(body.length)}`;
};
const B = '(GISMATE|Stuora)';
const DISPUTE = ` You can contact ${B} through the Imprint page to dispute this decision\\.`;
const disputeDe = (brand: string) => ` Über die Impressumsseite kannst du ${brand} kontaktieren, um der Entscheidung zu widersprechen.`;
const KIND: Record<string, [string, string]> = { job: ['Dein', 'Job'], trip: ['Dein', 'Ausflug'], event: ['Deine', 'Veranstaltung'] };

const RULES: Rule[] = [
  [new RegExp(`^Your ${B} account has been suspended\\. Reason: ([\\s\\S]*)${DISPUTE}$`),
    m => `Dein ${m[1]}-Konto wurde gesperrt. Begründung: ${endSentence(m[2])}${disputeDe(m[3])}`],
  [new RegExp(`^${B} moderators removed content you posted\\. Reason: ([\\s\\S]*)${DISPUTE}$`),
    m => `Die ${m[1]}-Moderation hat einen Inhalt von dir entfernt. Begründung: ${endSentence(m[2])}${disputeDe(m[3])}`],
  [new RegExp(`^Thank you for your report\\. Moderators reviewed it and found no violation of the ${B} rules\\.$`),
    m => `Danke für deine Meldung. Die Moderation hat sie geprüft und keinen Verstoß gegen die ${m[1]}-Regeln festgestellt.`],
  [/^Thank you for your report\. Moderators reviewed it and took action\.$/,
    () => 'Danke für deine Meldung. Die Moderation hat sie geprüft und Maßnahmen ergriffen.'],
  // Listings closed during the suspension stay closed (20261221090000_republish_after_suspension).
  [new RegExp(`^Your ${B} account suspension was lifted\\. ([\\s\\S]*) Listings closed during the suspension stay closed\\. You can republish each one from your account page\\.$`),
    m => `Die Sperre deines ${m[1]}-Kontos wurde aufgehoben. ${endSentence(m[2])} Anzeigen, die während der Sperre geschlossen wurden, bleiben geschlossen. Du kannst jede einzeln auf deiner Kontoseite wieder veröffentlichen.`],
  [new RegExp(`^Your ${B} account suspension was lifted\\. ([\\s\\S]*)$`),
    m => `Die Sperre deines ${m[1]}-Kontos wurde aufgehoben. ${endSentence(m[2])}`],
  [new RegExp(`^Your ${B} (job|trip|event) "([\\s\\S]*)" was approved and is now visible to (verified students|students|${B} members)\\.$`),
    m => { const [det, noun] = KIND[m[2]];
      const who = m[4] === 'verified students' ? 'verifizierte Studierende' : m[4] === 'students' ? 'Studierende' : `${m[5]}-Mitglieder`;
      return `${det} ${noun} „${m[3]}“ wurde freigegeben und ist jetzt für ${who} sichtbar.`; }],
  [new RegExp(`^Your ${B} (job|trip|event) "([\\s\\S]*)" was not approved\\. Reason: ([\\s\\S]*) (Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again\\.|You can edit it and it will be reviewed again\\.)$`),
    m => { const [det, noun] = KIND[m[2]];
      const tail = m[5].startsWith('Jobs') ? 'Jobs lassen sich nach dem Einreichen nicht bearbeiten: Schließe ihn und veröffentliche einen korrigierten Job, damit er erneut geprüft wird.'
        : 'Du kannst ihn bearbeiten; danach wird er erneut geprüft.'.replace('ihn', m[2] === 'event' ? 'sie' : 'ihn').replace('wird er', m[2] === 'event' ? 'wird sie' : 'wird er');
      return `${det} ${noun} „${m[3]}“ wurde nicht freigegeben. Begründung: ${endSentence(m[4])} ${tail}`; }],
];

// The same templates in English, with only the sentence end after the reason added.
const EN_RULES: Rule[] = [
  [new RegExp(`^(Your ${B} account has been suspended\\. Reason: |${B} moderators removed content you posted\\. Reason: )([\\s\\S]*)(${DISPUTE})$`),
    m => `${m[1]}${endSentence(m[4])}${m[5]}`],
  [new RegExp(`^(Your ${B} account suspension was lifted\\. )([\\s\\S]*)( Listings closed during the suspension stay closed\\. You can republish each one from your account page\\.)$`),
    m => `${m[1]}${endSentence(m[3])}${m[4]}`],
  [new RegExp(`^(Your ${B} account suspension was lifted\\. )([\\s\\S]*)$`), m => `${m[1]}${endSentence(m[3])}`],
  [new RegExp(`^(Your ${B} (?:job|trip|event) "[\\s\\S]*" was not approved\\. Reason: )([\\s\\S]*)( (?:Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again\\.|You can edit it and it will be reviewed again\\.))$`),
    m => `${m[1]}${endSentence(m[3])}${m[4]}`],
];

export function noticeText(message: string, language: 'en' | 'de'): string {
  if (language !== 'de') {
    for (const [pattern, render] of EN_RULES) {
      const m = message.match(pattern);
      if (m) return render(m);
    }
    return message;
  }
  for (const [pattern, render] of RULES) {
    const m = message.match(pattern);
    if (m) return render(m);
  }
  return message;
}
