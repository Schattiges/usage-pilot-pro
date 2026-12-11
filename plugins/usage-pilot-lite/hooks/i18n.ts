// The interface in more than one language. English is the source and the
// fallback: a text with no translation shows in English, never as a key.
// German covers the bar, the tabs, the help and the glossary; the Pro reports
// are English for now, and the help says so.

export type Lang = 'en' | 'de'

export const LANGS: readonly Lang[] = ['en', 'de']

/**
 * The language to use: the setting where it names one, else the first the
 * environment names that this plugin speaks, else English.
 */
export function detectLang(setting: string, hints: readonly (string | undefined)[]): Lang {
  const pick = (text: string | undefined): Lang | undefined => {
    const code = (text ?? '').trim().toLowerCase().slice(0, 2)

    return (LANGS as readonly string[]).includes(code) ? (code as Lang) : undefined
  }
  const chosen = setting.trim().toLowerCase()
  if (chosen && chosen !== 'auto') return pick(chosen) ?? 'en'
  for (const hint of hints) {
    // `C` and `POSIX` name no language; a list like `de_CH:en` is read in its order.
    for (const part of (hint ?? '').split(':')) {
      if (/^(c|posix)(\.|$)/i.test(part.trim())) continue
      const lang = pick(part)
      if (lang) return lang
    }
  }

  return 'en'
}

const DE: Record<string, string> = {
  // the bar
  ctx: 'Kontext',
  cache: 'Cache',
  hot: 'warm',
  cooling: 'kühlt ab',
  cold: 'kalt',
  session: 'Sitzung',
  today: 'heute',
  month: 'Monat',
  devices: 'Geräte',
  stopped: 'gestoppt',
  new: 'neu',
  kept: 'gehalten',
  'next msg': 'nächste Nachricht',
  Preflight: 'Vorab-Check',
  Handoff: 'Übergabe',
  Stats: 'Statistik',
  // the tabs
  Now: 'Jetzt',
  Insights: 'Einblicke',
  Context: 'Kontext',
  Devices: 'Geräte',
  Days: 'Tage',
  Weeks: 'Wochen',
  Months: 'Monate',
  Models: 'Modelle',
  Projects: 'Projekte',
  Sessions: 'Chats',
  // help
  'help.title': 'Hilfe',
  'help.search': 'Oder /usage-help <Wort>, um Befehle und Kennzahlen zu durchsuchen.',
  'help.partial': 'Deutsch gibt es für die Leiste, die Reiter, diese Hilfe und das Glossar. Die Pro-Berichte sind vorerst englisch.',
  '/usage-help glossary: what each figure means and how far to trust it': '/usage-help glossary: was jede Kennzahl bedeutet und wie weit man ihr trauen kann',
  '/usage-help explain <word>: one figure, for example "cold start" or "reserve"': '/usage-help explain <Wort>: eine Kennzahl, zum Beispiel "Kaltstart" oder "Reserve"',
  '/usage-help network: what can leave this computer, and whether it does now': '/usage-help network: was diesen Computer verlassen kann, und ob es das gerade tut',
  '/usage-help features: what is on, and how to change it': '/usage-help features: was eingeschaltet ist und wie man es ändert',
  '/usage-help commands: every command': '/usage-help commands: alle Befehle',
  // setup
  'setup.title': 'Einrichtung',
}

/** The glossary in German: the same keys as the English one, so a search finds either. */
export const GLOSSARY_DE: Record<string, readonly [string, string]> = {
  cost: ['Kosten zum API-Preis', 'Tokens aus deinen Transkripten, bewertet zu API-Listenpreisen. Eine Schätzung: Im Abo ist es der Betrag, den dieselbe Nutzung über die API gekostet hätte, nicht das, was du zahlst.'],
  saved: ['Cache-Ersparnis', 'Um wie viel Cache-Lesen günstiger war als dieselben Tokens als frische Eingabe, beim Modell, das sie gelesen hat. Aus Token-Zahlen gemessen; der Preis ist der Listenpreis.'],
  'hit rate': ['Cache-Trefferquote', 'Der Anteil der Prompt-Tokens, der aus dem Cache gelesen wurde. Gemessen.'],
  'cold start': ['Kaltstart', 'Eine Anfrage, die den Kontext neu in den Cache schreiben musste, weil der Cache abgelaufen war oder sich der Prompt davor geändert hat. Die Mehrkosten sind das Schreiben abzüglich des Lesens, das es sonst gewesen wäre.'],
  ttl: ['Cache-Lebensdauer (TTL)', 'Wie lange ein Cache-Eintrag ohne Lesen lebt: fünf Minuten oder eine Stunde. Von der App übernommen, wo sie es meldet, sonst aus dem, was deine Anfragen geschrieben haben.'],
  timer: ['Cache-Timer', 'Zeit, bis der Cache abläuft. Die Uhr ist die der App, wo sie eine meldet; sonst startet sie bei der letzten Anfrage, die den Cache gelesen oder geschrieben hat. Dann ist sie erschlossen und so beschriftet.'],
  limit: ['Limit-Fenster', 'Das 5-Stunden- und das 7-Tage-Fenster deines Abos, wie die App sie in Prozent meldet. Nach einem Reset steht dort "neu", bis die App einen frischen Wert meldet.'],
  reserve: ['Limit-Reserve', 'Ein Teil jedes Limits, den du zurückhältst. Warnungen und Keep-warm behandeln das Limit entsprechend früher als voll. Nur lokal: Der Anbieter weiss nichts davon.'],
  pace: ['Tempo', 'Nutzung bisher gegenüber der vergangenen Zeit eines Fensters oder Monats, und wo sie landet, wenn es so weitergeht. Eine Prognose aus deinen eigenen Tagen.'],
  'keep-warm': ['Keep-warm-Ping', 'Eine winzige Anfrage, die den Cache liest, damit er nicht abläuft, während du weg bist. Sie kostet ein Cache-Lesen. Aus, solange du es nicht einschaltest; im Modus smart nur, solange sie voraussichtlich weniger kostet als der Kaltstart, den sie vermeidet.'],
  'break-even': ['Break-even', 'Der Punkt, ab dem weitere Keep-warm-Pings oder eine Übergabe mehr kosten, als sie sparen. Danach hört das Plugin auf oder sagt es.'],
  overhead: ['Eigenverbrauch des Plugins', 'Was die eigenen Modellaufrufe dieses Plugins kosten: Keep-warm-Pings, Vorab-Checks, Auto-Effort und Übergaben. Einmal gezählt, dort, wo sie entstehen.'],
  context: ['Kontextgrösse', 'Die Tokens, die jede Anfrage neu liest. Von der App gemeldet. Je grösser, desto teurer jeder Zug und jeder Kaltstart.'],
  handoff: ['Übergabe (Handoff)', 'Eine Zusammenfassung dieses Chats, von einem Modell geschrieben, damit du in einem frischen Chat mit kleinem Kontext weitermachen kannst. Ein Modellaufruf, der vorher fragt.'],
  preflight: ['Vorab-Check (Preflight)', 'Eine Prüfung deines Prompts vor dem Senden: Effort, Plan, Kosten und eine bessere Formulierung. Ein Modellaufruf; er läuft, wenn du ihn verlangst, ausser du stellst ihn auf immer.'],
  roi: ['Abo-Wert', 'Die Kosten des Abrechnungszeitraums zum API-Preis gegenüber dem Preis deines Abos. Es sagt, was die Nutzung über die API gekostet hätte; ein Abo wird nicht nach Tokens berechnet.'],
  confidence: ['Gemessen, gemeldet, erschlossen, geschätzt', 'Gemessen: aus Token-Zahlen gezählt. Gemeldet: Die App hat es gesagt. Erschlossen: aus anderen Fakten hergeleitet. Geschätzt: eine Prognose. Jede Kennzahl, die nicht gemessen ist, ist so beschriftet.'],
}

/** A text in the language asked for, or as it is where there is no translation. */
export function tr(lang: Lang, text: string): string {
  return lang === 'de' ? (DE[text] ?? text) : text
}

/** How many of the given texts have a translation: what the help reports as covered. */
export function coverage(lang: Lang, texts: readonly string[]): number {
  return lang === 'en' ? texts.length : texts.filter(t => t in DE).length
}
