/**
 * The bot's player-facing text in each supported language. Placeholders such as `{name}` are filled in by {@link t}.
 * Quizmaster-only replies (command errors) stay in English.
 */
const English = {
  roundStart: "Round {number} of {count}: {name}",
  roundIntro: "{questions} {questionsWord}, {seconds} seconds each. Get ready!",
  question: "question",
  questions: "questions",
  doublePoints: "Points ×{multiplier} this round!",
  quizQuestion: "Quiz Question",
  roundQuestion: "Round {round} · Question {number}",
  pickAnswer: "Pick an answer with the buttons below.",
  typeAnswer: "Press **Answer** and type your answer.",
  typeNumber: "Press **Answer** and type a number. The closest guess wins if nobody is spot on.",
  typeOrder: "Press **Answer** and type the letters in the right order, such as BCAD.",
  endsIn: "Ends {time}",
  answeredCount: "{count} answered",
  paused: "Paused",
  closed: "Closed",
  answerButton: "Answer",
  wagerButton: "Wager",
  hintButton: "Hint",
  wagerExplained: "🔥 buttons wager: half as many points again if right, lose half if wrong.",
  summaryTitle: "Answer for question {number}",
  correctCount: "{count} got it right!",
  correctAnswer: "The correct answer was: {answer}",
  explanation: "Explanation: {text}",
  roundResults: "Round {number} results: {name}",
  gameTotals: "Game totals",
  teamTotals: "Team standings",
  nobodyAnswered: "Nobody answered this time.",
  andMore: "…and {count} more",
  pointsOne: "{count} point",
  pointsMany: "{count} points",
  congratulations: "🎉 Congratulations!",
  winnerOne: "{names} wins the quiz!",
  winnerMany: "{names} share first place!",
  tieNoQuestion: "Every question was played, so no spare question remained for a tie-breaker.",
  tieNobodyRight: "Nobody got the sudden-death question right, so the tie stands.",
  topThree: "Top 3",
  finalStandings: "Final standings",
  quizOver: "The quiz is over!",
  nobodyScored: "Nobody scored this time. Thanks for playing!",
  tieBreakTitle: "⚔️ Tie-breaker!",
  tieBreakIntro: "{names} are tied for first. Sudden death: the first right answer wins.",
  eliminated: "Knocked out: {names}",
  lostLife: "Lost a life: {names}",
  fastestRight: "⚡ Fastest right answer: {name}",
  lastStanding: "{name} is the last one standing!",
  answerLocked: "Your answer is locked in. Your first answer to each question is the one that counts.",
  wagerLocked: "🔥 Wager placed! Your answer is locked in. Your first answer to each question is the one that counts.",
  alreadyAnswered: "You've already answered this question.",
  notPlaying: "You're out of this game, but you can keep watching!",
  noQuizRunning: "There's no question open right now.",
  hintFiftyFifty: "💡 50:50: it's not {first} or {second}. Using a hint halves your points for this question.",
  hintText: "💡 Hint: {hint}. Using a hint halves your points for this question.",
  noHint: "There's no hint for this question.",
  youRight: "✅ You answered {answer} — right! +{points}",
  youWrong: "❌ You answered {answer}. The answer was {correct}.{penalty}",
  wagerLost: " Your wager cost {points}.",
  achievementsTitle: "🏅 New achievements",
  modalTitle: "Your answer",
  modalLabel: "Answer",
  modalNumber: "Your number",
  modalOrder: "Letters in order",
} as const satisfies Record<string, string>;

/** A piece of translatable text. */
export type TextKey = keyof typeof English;

type Dictionary = Record<TextKey, string>;

const Spanish: Dictionary = {
  roundStart: "Ronda {number} de {count}: {name}",
  roundIntro: "{questions} {questionsWord}, {seconds} segundos cada una. ¡Preparados!",
  question: "pregunta",
  questions: "preguntas",
  doublePoints: "¡Puntos ×{multiplier} en esta ronda!",
  quizQuestion: "Pregunta del quiz",
  roundQuestion: "Ronda {round} · Pregunta {number}",
  pickAnswer: "Elige una respuesta con los botones de abajo.",
  typeAnswer: "Pulsa **Responder** y escribe tu respuesta.",
  typeNumber: "Pulsa **Responder** y escribe un número. Si nadie acierta, gana el más cercano.",
  typeOrder: "Pulsa **Responder** y escribe las letras en el orden correcto, por ejemplo BCAD.",
  endsIn: "Termina {time}",
  answeredCount: "{count} han respondido",
  paused: "En pausa",
  closed: "Cerrada",
  answerButton: "Responder",
  wagerButton: "Apostar",
  hintButton: "Pista",
  wagerExplained: "Los botones 🔥 apuestan: la mitad de puntos extra si aciertas, pierdes la mitad si fallas.",
  summaryTitle: "Respuesta de la pregunta {number}",
  correctCount: "¡{count} acertaron!",
  correctAnswer: "La respuesta correcta era: {answer}",
  explanation: "Explicación: {text}",
  roundResults: "Resultados de la ronda {number}: {name}",
  gameTotals: "Totales del juego",
  teamTotals: "Clasificación por equipos",
  nobodyAnswered: "Nadie respondió esta vez.",
  andMore: "…y {count} más",
  pointsOne: "{count} punto",
  pointsMany: "{count} puntos",
  congratulations: "🎉 ¡Enhorabuena!",
  winnerOne: "¡{names} gana el quiz!",
  winnerMany: "¡{names} comparten el primer puesto!",
  tieNoQuestion: "Se jugaron todas las preguntas, así que no quedó ninguna para el desempate.",
  tieNobodyRight: "Nadie acertó la pregunta de muerte súbita, así que el empate se mantiene.",
  topThree: "Top 3",
  finalStandings: "Clasificación final",
  quizOver: "¡Se acabó el quiz!",
  nobodyScored: "Nadie puntuó esta vez. ¡Gracias por jugar!",
  tieBreakTitle: "⚔️ ¡Desempate!",
  tieBreakIntro: "{names} empatan en primer lugar. Muerte súbita: gana la primera respuesta correcta.",
  eliminated: "Eliminados: {names}",
  lostLife: "Pierden una vida: {names}",
  fastestRight: "⚡ Respuesta correcta más rápida: {name}",
  lastStanding: "¡{name} es el último en pie!",
  answerLocked: "Tu respuesta está registrada. Solo cuenta tu primera respuesta a cada pregunta.",
  wagerLocked: "🔥 ¡Apuesta hecha! Tu respuesta está registrada. Solo cuenta tu primera respuesta a cada pregunta.",
  alreadyAnswered: "Ya has respondido a esta pregunta.",
  notPlaying: "Estás fuera de esta partida, ¡pero puedes seguir mirando!",
  noQuizRunning: "Ahora mismo no hay ninguna pregunta abierta.",
  hintFiftyFifty: "💡 50:50: no es {first} ni {second}. Usar una pista reduce a la mitad tus puntos de esta pregunta.",
  hintText: "💡 Pista: {hint}. Usar una pista reduce a la mitad tus puntos de esta pregunta.",
  noHint: "Esta pregunta no tiene pista.",
  youRight: "✅ Respondiste {answer}: ¡correcto! +{points}",
  youWrong: "❌ Respondiste {answer}. La respuesta era {correct}.{penalty}",
  wagerLost: " Tu apuesta te costó {points}.",
  achievementsTitle: "🏅 Nuevos logros",
  modalTitle: "Tu respuesta",
  modalLabel: "Respuesta",
  modalNumber: "Tu número",
  modalOrder: "Letras en orden",
};

const French: Dictionary = {
  roundStart: "Manche {number} sur {count} : {name}",
  roundIntro: "{questions} {questionsWord}, {seconds} secondes chacune. Préparez-vous !",
  question: "question",
  questions: "questions",
  doublePoints: "Points ×{multiplier} pour cette manche !",
  quizQuestion: "Question du quiz",
  roundQuestion: "Manche {round} · Question {number}",
  pickAnswer: "Choisissez une réponse avec les boutons ci-dessous.",
  typeAnswer: "Appuyez sur **Répondre** et tapez votre réponse.",
  typeNumber: "Appuyez sur **Répondre** et tapez un nombre. Si personne ne tombe juste, le plus proche gagne.",
  typeOrder: "Appuyez sur **Répondre** et tapez les lettres dans le bon ordre, par exemple BCAD.",
  endsIn: "Se termine {time}",
  answeredCount: "{count} ont répondu",
  paused: "En pause",
  closed: "Fermée",
  answerButton: "Répondre",
  wagerButton: "Parier",
  hintButton: "Indice",
  wagerExplained: "Les boutons 🔥 parient : moitié de points en plus si c'est juste, moitié en moins sinon.",
  summaryTitle: "Réponse à la question {number}",
  correctCount: "{count} ont trouvé !",
  correctAnswer: "La bonne réponse était : {answer}",
  explanation: "Explication : {text}",
  roundResults: "Résultats de la manche {number} : {name}",
  gameTotals: "Totaux de la partie",
  teamTotals: "Classement des équipes",
  nobodyAnswered: "Personne n'a répondu cette fois.",
  andMore: "…et {count} de plus",
  pointsOne: "{count} point",
  pointsMany: "{count} points",
  congratulations: "🎉 Félicitations !",
  winnerOne: "{names} remporte le quiz !",
  winnerMany: "{names} se partagent la première place !",
  tieNoQuestion: "Toutes les questions ont été jouées, il n'en restait aucune pour départager.",
  tieNobodyRight: "Personne n'a trouvé la question de mort subite, l'égalité est maintenue.",
  topThree: "Top 3",
  finalStandings: "Classement final",
  quizOver: "Le quiz est terminé !",
  nobodyScored: "Personne n'a marqué cette fois. Merci d'avoir joué !",
  tieBreakTitle: "⚔️ Départage !",
  tieBreakIntro: "{names} sont à égalité en tête. Mort subite : la première bonne réponse gagne.",
  eliminated: "Éliminés : {names}",
  lostLife: "Perdent une vie : {names}",
  fastestRight: "⚡ Bonne réponse la plus rapide : {name}",
  lastStanding: "{name} est le dernier survivant !",
  answerLocked: "Votre réponse est enregistrée. Seule votre première réponse à chaque question compte.",
  wagerLocked: "🔥 Pari placé ! Votre réponse est enregistrée. Seule votre première réponse à chaque question compte.",
  alreadyAnswered: "Vous avez déjà répondu à cette question.",
  notPlaying: "Vous êtes éliminé de cette partie, mais vous pouvez continuer à regarder !",
  noQuizRunning: "Aucune question n'est ouverte pour le moment.",
  hintFiftyFifty: "💡 50:50 : ce n'est ni {first} ni {second}. Un indice divise par deux vos points pour cette question.",
  hintText: "💡 Indice : {hint}. Un indice divise par deux vos points pour cette question.",
  noHint: "Cette question n'a pas d'indice.",
  youRight: "✅ Vous avez répondu {answer} : juste ! +{points}",
  youWrong: "❌ Vous avez répondu {answer}. La réponse était {correct}.{penalty}",
  wagerLost: " Votre pari vous a coûté {points}.",
  achievementsTitle: "🏅 Nouveaux succès",
  modalTitle: "Votre réponse",
  modalLabel: "Réponse",
  modalNumber: "Votre nombre",
  modalOrder: "Lettres dans l'ordre",
};

const German: Dictionary = {
  roundStart: "Runde {number} von {count}: {name}",
  roundIntro: "{questions} {questionsWord}, je {seconds} Sekunden. Macht euch bereit!",
  question: "Frage",
  questions: "Fragen",
  doublePoints: "Punkte ×{multiplier} in dieser Runde!",
  quizQuestion: "Quizfrage",
  roundQuestion: "Runde {round} · Frage {number}",
  pickAnswer: "Wähle eine Antwort mit den Knöpfen unten.",
  typeAnswer: "Drücke **Antworten** und tippe deine Antwort.",
  typeNumber: "Drücke **Antworten** und tippe eine Zahl. Trifft niemand genau, gewinnt die nächste Schätzung.",
  typeOrder: "Drücke **Antworten** und tippe die Buchstaben in der richtigen Reihenfolge, z. B. BCAD.",
  endsIn: "Endet {time}",
  answeredCount: "{count} haben geantwortet",
  paused: "Pausiert",
  closed: "Geschlossen",
  answerButton: "Antworten",
  wagerButton: "Wetten",
  hintButton: "Tipp",
  wagerExplained: "🔥-Knöpfe wetten: die Hälfte der Punkte extra bei richtig, die Hälfte weniger bei falsch.",
  summaryTitle: "Antwort auf Frage {number}",
  correctCount: "{count} lagen richtig!",
  correctAnswer: "Die richtige Antwort war: {answer}",
  explanation: "Erklärung: {text}",
  roundResults: "Ergebnis Runde {number}: {name}",
  gameTotals: "Gesamtstand",
  teamTotals: "Teamwertung",
  nobodyAnswered: "Diesmal hat niemand geantwortet.",
  andMore: "…und {count} weitere",
  pointsOne: "{count} Punkt",
  pointsMany: "{count} Punkte",
  congratulations: "🎉 Glückwunsch!",
  winnerOne: "{names} gewinnt das Quiz!",
  winnerMany: "{names} teilen sich Platz eins!",
  tieNoQuestion: "Alle Fragen wurden gespielt, für ein Stechen war keine mehr übrig.",
  tieNobodyRight: "Niemand hat die Stechfrage richtig beantwortet, also bleibt es beim Gleichstand.",
  topThree: "Top 3",
  finalStandings: "Endstand",
  quizOver: "Das Quiz ist vorbei!",
  nobodyScored: "Diesmal hat niemand gepunktet. Danke fürs Mitspielen!",
  tieBreakTitle: "⚔️ Stechen!",
  tieBreakIntro: "{names} liegen gleichauf vorn. Sudden Death: Die erste richtige Antwort gewinnt.",
  eliminated: "Ausgeschieden: {names}",
  lostLife: "Verlieren ein Leben: {names}",
  fastestRight: "⚡ Schnellste richtige Antwort: {name}",
  lastStanding: "{name} ist als Letzte(r) übrig!",
  answerLocked: "Deine Antwort ist gespeichert. Nur deine erste Antwort auf jede Frage zählt.",
  wagerLocked: "🔥 Wette platziert! Deine Antwort ist gespeichert. Nur deine erste Antwort auf jede Frage zählt.",
  alreadyAnswered: "Du hast diese Frage schon beantwortet.",
  notPlaying: "Du bist in diesem Spiel raus, kannst aber weiter zuschauen!",
  noQuizRunning: "Gerade ist keine Frage offen.",
  hintFiftyFifty: "💡 50:50: Es ist weder {first} noch {second}. Ein Tipp halbiert deine Punkte für diese Frage.",
  hintText: "💡 Tipp: {hint}. Ein Tipp halbiert deine Punkte für diese Frage.",
  noHint: "Für diese Frage gibt es keinen Tipp.",
  youRight: "✅ Du hast {answer} geantwortet: richtig! +{points}",
  youWrong: "❌ Du hast {answer} geantwortet. Richtig war {correct}.{penalty}",
  wagerLost: " Deine Wette hat dich {points} gekostet.",
  achievementsTitle: "🏅 Neue Erfolge",
  modalTitle: "Deine Antwort",
  modalLabel: "Antwort",
  modalNumber: "Deine Zahl",
  modalOrder: "Buchstaben in Reihenfolge",
};

const Dictionaries = new Map<string, Dictionary>([
  ["en", English],
  ["es", Spanish],
  ["fr", French],
  ["de", German],
]);

/** The languages the bot speaks. */
export const SupportedLocales = [...Dictionaries.keys()];

/**
 * Finds the closest supported language for a locale, and its text.
 *
 * @param locale - A Discord or BCP 47 locale.
 * @returns The language code and its dictionary, defaulting to English.
 */
function lookupLanguage(locale: string | undefined): [string, Dictionary] {
  // "es-ES" and "en-GB" use their language's text.
  const language = (locale ?? "en").toLowerCase().replace(/-.*$/, "");
  const dictionary = Dictionaries.get(language);
  return dictionary ? [language, dictionary] : ["en", English];
}

/**
 * Picks the closest supported language for a Discord locale such as "es-ES" or "en-GB".
 *
 * @param locale - A Discord or BCP 47 locale.
 * @returns A supported language code, defaulting to English.
 */
export function resolveLocale(locale: string | undefined): string {
  return lookupLanguage(locale)[0];
}

/**
 * Looks up a piece of text and fills in its placeholders.
 *
 * @param locale - The language, as returned by {@link resolveLocale} or a Discord locale.
 * @param key - The text to look up.
 * @param values - Values for the placeholders.
 * @returns The translated text.
 */
export function t(locale: string | undefined, key: TextKey, values: Record<string, string | number> = {}): string {
  const [, dictionary] = lookupLanguage(locale);
  return dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Joins names as a list in the given language, such as "A, B and C".
 *
 * @param locale - The language.
 * @param names - The names.
 * @returns The joined list.
 */
export function joinNames(locale: string | undefined, names: readonly string[]): string {
  return new Intl.ListFormat(resolveLocale(locale), { style: "long", type: "conjunction" }).format(names);
}

/**
 * Formats a number of points in the given language.
 *
 * @param locale - The language.
 * @param count - The points.
 * @returns For example "1 point" or "250 points".
 */
export function points(locale: string | undefined, count: number): string {
  return t(locale, count === 1 ? "pointsOne" : "pointsMany", { count });
}
