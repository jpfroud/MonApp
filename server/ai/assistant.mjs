import { createMutationRate } from '../mutation-rate.mjs';
import { phrase } from '../phrase.mjs';
import { RequestError } from '../validation.mjs';
import { readAiConfig } from './config.mjs';
import { fittedContents } from './contents.mjs';
import { features } from './features.mjs';
import { boardParts, fittedNotes, gatheredNotes } from './whole-board.mjs';
import { estimatedTokens } from './text.mjs';
import { UnusableAnswer } from './prompts.mjs';
import { AiFailure, createChatProvider } from './provider.mjs';

const hour = 60 * 60 * 1000;
/** Ce que lit la personne. Rien n’y nomme l’adresse, le modèle ni la réponse du serveur : le détail est dans la vérification de l’exploitation. */
const answers = {
  timeout: [504, 'ai_timeout', phrase('L’IA n’a pas répondu à temps. Réessayez, ou choisissez moins d’objets.')],
  cut: [502, 'ai_cut', phrase('La réponse de l’IA est incomplète. Choisissez moins d’objets, puis réessayez.')],
  too_long: [413, 'ai_too_long', phrase('Il y a trop de texte pour l’IA. Choisissez moins d’objets.')],
  provider_busy: [429, 'ai_busy', phrase('L’IA reçoit trop de demandes. Réessayez dans un instant.')],
  unusable: [502, 'ai_unusable', phrase('L’IA n’a pas rendu un résultat utilisable. Réessayez, ou choisissez d’autres objets.')],
};
/** Sans sélection, « choisissez moins d’objets » ne veut rien dire. */
const unselected = {
  timeout: phrase('L’IA n’a pas répondu à temps. Réessayez plus tard.'),
  cut: phrase('La réponse de l’IA est incomplète. Réessayez.'),
  unusable: phrase('L’IA n’a pas rendu un résultat utilisable. Réessayez, ou formulez autrement.'),
};
const tooLong = { board: phrase('Le contexte de cette IA est trop petit pour lire ce tableau.'), nothing: phrase('Votre demande est trop longue pour cette IA. Raccourcissez-la.') };
/** Un grand tableau ne tient pas une place plus longtemps que trois demandes. */
const wholeBoardDelays = 3;
const unavailable = [502, 'ai_unavailable', phrase('L’IA ne répond pas pour l’instant. Rien n’a changé sur le tableau.')];
const poor = new Set(['empty', 'unreadable', 'oversized', 'unusable']);

function publicFailure(reason, reads) {
  const kind = poor.has(reason) ? 'unusable' : reason;
  const [status, code, message] = answers[kind] ?? unavailable;
  return new RequestError(status, code, reads && (kind === 'too_long' ? tooLong[reads] : unselected[kind]) || message);
}

/** Place laissée aux contenus : le contexte, moins la réponse, les consignes et une marge d’estimation. */
const roomFor = ({ contextTokens, outputTokens }) => Math.floor((contextTokens - outputTokens - 700) * 0.9);

/**
 * L’IA de l’installation. Sans réglage, `enabled` est faux et personne n’en voit rien. `log` ne reçoit que qui, quand, quelle
 * fonction et quelle taille : jamais un contenu, une réponse ou un message du serveur. `limits` : à plusieurs pods, les compteurs qu’ils partagent
 * (shared-limits.mjs) ; un pod seul compte en mémoire.
 */
export function createAssistant(env, { log = entry => console.log(JSON.stringify(entry)), now = Date.now, limits } = {}) {
  const config = readAiConfig(env, Object.keys(features));
  const { settings } = config;
  const providers = settings && new Map(Array.from(settings.models, ([name, model]) => [name, createChatProvider(model)]));
  const providerFor = feature => providers.get(settings.chosen[feature] ?? settings.first);
  const rate = (name, limit, message) => {
    if (limits) return limits.budget(`ai-${name}`, { most: limit, window: hour, refuse: () => new RequestError(429, 'rate_limited', message) });
    const count = createMutationRate({ limit, window: hour, maxUsers: 10_000, message });
    return { check: id => count(id, false), async ready(id) { count(id, false); }, async take(id) { count(id); } };
  };
  const perPerson = settings && rate('person', settings.limits.person, phrase('Vous avez atteint le nombre de demandes à l’IA prévu pour une heure. Réessayez plus tard.'));
  const perSpace = settings && rate('space', settings.limits.space, phrase('Cet espace a atteint le nombre de demandes à l’IA prévu pour une heure. Réessayez plus tard.'));
  const overall = settings && rate('total', settings.limits.total, phrase('L’IA a atteint le nombre de demandes prévu pour une heure. Réessayez plus tard.'));
  // Hors des espaces, la moitié du total au plus : des comptes ouverts en série ne privent pas les espaces.
  const outside = settings && rate('outside', Math.max(1, Math.floor(settings.limits.total / 2)), phrase('L’IA a atteint le nombre de demandes prévu pour une heure. Réessayez plus tard.'));
  /** Demandes en cours : vrai pour un tableau hors d’un espace. */
  const running = new Map();

  /** `again` compte et vérifie chaque nouvel envoi du même contenu. */
  async function ask(provider, request, read, signal, again) {
    let { messages } = request;
    for (let left = 1; ; left -= 1) {
      const { text, cut } = await provider.complete({ ...request, messages, recheck: again.check }, signal);
      try {
        if (cut && request.schema) throw new AiFailure('cut');
        // Un texte coupé reste utile sans sa dernière ligne ; la personne apprend qu’il manque la fin.
        const kept = cut && text.includes('\n') ? text.slice(0, text.lastIndexOf('\n')) : text;
        return { ...read(kept), ...(cut && { cut: true }), received: text.length };
      } catch (error) {
        if (!(error instanceof UnusableAnswer)) throw error;
        if (!left) throw new AiFailure('unusable');
        await again();
        const [system, user] = messages;
        messages = [system, { ...user, content: `${user.content}\n\nUn premier essai a échoué. ${error.hint}` }];
      }
    }
  }

  /**
   * Un tableau entier. S’il tient dans une demande, il part d’un coup ; sinon chaque partie rend ses notes, puis une dernière demande les réunit.
   * `next` compte et vérifie chaque demande après la première, et rend les objets supprimés depuis : leur texte ne part plus.
   */
  async function readWhole(definition, { chosen, prompt, provider, next, onProgress, use, onText }, given) {
    const room = roomFor(provider) - estimatedTokens(prompt ?? '');
    let items = given;
    let plan = boardParts(items, room);
    if (!plan.parts.length) throw publicFailure('too_long', 'board');
    const fits = plan.parts.length === 1 && plan.read === items.length;
    if (!fits && definition.order) {
      items = definition.order(items, prompt);
      plan = boardParts(items, room);
      if (!plan.parts.length) throw publicFailure('too_long', 'board');
    }
    const { parts, read, shortened } = plan;
    let [{ lines }] = parts;
    let cut = false;
    if (!fits) {
      const points = Math.max(3, Math.min(12, Math.floor(room / (parts.length * 45))));
      const notes = [];
      for (const [index, part] of parts.entries()) {
        const gone = index ? await next() : undefined;
        onProgress?.(index + 1, parts.length + 1);
        const kept = gone?.size ? part.lines.filter((_, at) => !gone.has(items[part.from + at].id)) : part.lines;
        const found = await use({ messages: definition.gather(kept, { prompt, points }) }, text => ({ notes: gatheredNotes(text, items, part, points) }));
        notes.push(...found.notes);
        cut ||= Boolean(found.cut);
      }
      lines = fittedNotes(notes, room);
      if (!lines) throw publicFailure('too_long', 'board');
      if (!lines.length && definition.nothing) return { ...definition.nothing(), read, total: items.length, ...(cut && { cut }), shortened };
      if (!lines.length) throw new AiFailure('unusable');
      await next();
      onProgress?.(parts.length + 1, parts.length + 1);
    }
    const result = await use({ messages: definition.messages(lines, chosen, { prompt, gathered: !fits }), schema: definition.schema?.(items, chosen), onText },
      text => definition.read(text, items, chosen));
    return { ...result, read, total: items.length, shortened, ...((cut || result.cut) && { cut: true }) };
  }

  return {
    enabled: Boolean(providers),
    config,
    providers,
    /** Où l’IA est permise : hors des espaces ou non, et dans lesquels. Voir board-ai.mjs. */
    offer: { personalBoards: Boolean(settings?.personalBoards), spaces: settings?.spaces ?? null },
    /** Nom lisible de l’IA qui répond à chaque fonction, quand l’exploitation en donne un. */
    labels: providers && Object.fromEntries(Object.keys(features).flatMap(feature => { const { label } = providerFor(feature); return label ? [[feature, label]] : []; })),
    /** Avant toute lecture du tableau : une demande déjà refusée ne fait rien travailler. Rend de quoi libérer la place. */
    enter(person) {
      if (running.has(person)) throw new RequestError(429, 'ai_one_at_a_time', 'Une demande à l’IA est déjà en cours sur votre compte. Attendez sa fin ou annulez-la.');
      if (running.size >= settings.limits.concurrent) throw publicFailure('provider_busy');
      perPerson.check(person);
      overall.check('all');
      running.set(person, false);
      return () => { running.delete(person); };
    },
    /**
     * `language` : langue de la personne, un code de `languages`. `space` compte pour tout l’espace ; absent, le tableau est hors d’un espace. `onText` reçoit de quoi lire le texte déjà écrit et nettoyé,
     * à appeler seulement quand il va se montrer.
     */
    async run({ feature, options, prompt, language, items, person, space, board, signal, onText, onProgress, beforeNext }) {
      const definition = features[feature];
      const provider = providerFor(feature);
      const chosen = definition.options(options);
      // Un texte à réécrire part entier, et sa nouvelle version doit tenir dans une réponse.
      const fit = () => definition.reads === 'board' ? { shortened: 0 } : definition.whole ? fittedContents(items, Math.min(roomFor(provider), provider.outputTokens), [8192]) : fittedContents(items, roomFor(provider));
      let fitted = fit();
      if (!fitted || definition.whole && fitted.shortened) throw publicFailure('too_long', definition.reads);
      if (!space) {
        // Les tableaux personnels ne prennent jamais toutes les places : la moitié reste aux espaces.
        const personal = Array.from(running.values()).filter(Boolean).length;
        if (personal >= Math.max(1, Math.floor(settings.limits.concurrent / 2))) throw publicFailure('provider_busy');
        outside.check('all');
        if (running.has(person)) running.set(person, true);
      } else perSpace.check(space);
      // Une partie de plus compte aussi pour la personne ; une reprise, due au modèle, compte seulement pour l’espace et l’installation.
      const shared = space ? [perSpace, space] : [outside, 'all'];
      /** Refuse avant de rien dépenser : une limite atteinte ne coûte rien aux deux autres. */
      const charge = async own => {
        const counters = [...own ? [[perPerson, person]] : [], [overall, 'all'], shared];
        for (const [counter, id] of counters) await counter.ready(id);
        for (const [counter, id] of counters) await counter.take(id);
      };
      // Compter peut attendre la base : les droits et ce qui a disparu se relisent après.
      const again = async own => { beforeNext?.(); await charge(own); return beforeNext?.(); };
      again.check = () => { beforeNext?.(); };
      const bounded = definition.reads === 'board' ? AbortSignal.timeout(provider.timeoutMs * wholeBoardDelays) : undefined;
      const limit = bounded && signal ? AbortSignal.any([signal, bounded]) : bounded ?? signal;
      await charge(true);
      // Compter en commun a pu attendre la base : rien ne part sans relire les droits, ni avec un objet supprimé entre-temps.
      const gone = limits && beforeNext?.();
      if (gone?.size) {
        items = items.filter(({ id }) => !gone.has(id));
        if (!items.length) throw new RequestError(409, 'ai_source_removed', phrase('Ce que l’IA devait lire vient d’être supprimé.'));
        fitted = fit();
      }
      const started = now();
      const entry = { event: 'ai.request', at: new Date(started).toISOString(), person, board, feature, model: provider.name, objects: items.length };
      let outcome = 'ok';
      let sent = 0;
      let received = 0;
      let calls = 0;
      const use = async (request, read) => {
        calls += 1;
        sent += request.messages.reduce((total, { content }) => total + content.length, 0);
        const { received: length, ...result } = await ask(provider, { maxTokens: provider.outputTokens, ...request }, read, limit, again);
        received += length;
        return result;
      };
      const written = onText && definition.preview && (shown => onText(() => definition.preview(shown())));
      try {
        const { shortened = fitted.shortened, ...result } = definition.reads === 'board'
          ? await readWhole(definition, { chosen, prompt, provider, next: () => again(true), onProgress, use, onText: written }, items)
          : await use({ messages: definition.messages(fitted.lines, chosen, { prompt, language, items }), schema: definition.schema?.(items, chosen), onText: written }, text => definition.read(text, items, chosen));
        return { ...result, ...(shortened && { shortened }) };
      } catch (error) {
        if (bounded?.aborted && !signal?.aborted) { outcome = 'timeout'; throw publicFailure('timeout', definition.reads); }
        outcome = signal?.aborted ? 'cancelled' : error instanceof AiFailure ? error.reason : 'error';
        if (signal?.aborted || !(error instanceof AiFailure)) throw error;
        throw publicFailure(error.reason, definition.reads);
      } finally {
        log({ ...entry, calls, sentChars: sent, receivedChars: received, ms: now() - started, outcome });
      }
    },
    close() { for (const provider of providers?.values() ?? []) provider.close(); },
  };
}
