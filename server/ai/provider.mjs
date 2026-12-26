import { lookup as systemLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import tls from 'node:tls';
import { RequestError } from '../validation.mjs';
import { optionalAbilities, readHeaders, readKey } from './config.mjs';

/** Raisons d’échec, seules à sortir d’ici : jamais le corps d’une erreur, qui peut citer la clé ou le contenu envoyé. */
export class AiFailure extends Error {
  constructor(reason, status) {
    super(`AI provider: ${reason}`);
    this.reason = reason;
    if (status) this.status = status;
  }
}

const rawLimit = 8 * 1024 * 1024;
const textLimit = 200_000;
const errorLimit = 16 * 1024;
const lineLimit = 256 * 1024;
/** Un petit modèle part parfois en boucle de blancs. */
const blankLimit = 2000;

const inside = new BlockList();
for (const [network, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]]) inside.addSubnet(network, bits, 'ipv4');
inside.addAddress('::1', 'ipv6');
inside.addSubnet('fc00::', 7, 'ipv6');
const isInside = (address, family) => inside.check(address, family === 6 ? 'ipv6' : 'ipv4');

/** Sans TLS, un nom déclaré interne doit bien mener à une adresse interne. */
const insideLookup = lookup => (host, options, done) => {
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.length || !found.every(({ address, family }) => isInside(address, family))) return done(Object.assign(new Error('not an internal address'), { code: 'AI_NOT_INTERNAL' }));
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
};

function networkReason(error) {
  const { code = '' } = error;
  if (error instanceof AiFailure || error instanceof RequestError) return error;
  if (code === 'AI_NOT_INTERNAL') return new AiFailure('not_internal');
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new AiFailure('dns');
  if (/CERT|SIGNATURE|TLS|SSL|ISSUER|SELF_SIGNED|EPROTO/u.test(code)) return new AiFailure('tls');
  return new AiFailure('unreachable');
}

const thoughtOpening = /^\s*(?:<(?:think|thinking|reasoning)>|\[think\])/iu;
const thoughtClosing = /<\/(?:think|thinking|reasoning)>|\[\/think\]/giu;

/**
 * Ce qu’un modèle écrit avant de répondre n’est pas sa réponse. Selon le serveur, sa réflexion arrive dans un champ à part, jamais lu ici, ou
 * entre deux balises, dont la première manque parfois. `hidden` : la dernière balise n’est pas encore venue.
 */
export function splitThinking(text) {
  let end = -1;
  for (const { 0: tag, index } of text.matchAll(thoughtClosing)) end = index + tag.length;
  if (end >= 0) return { text: text.slice(end).trimStart(), unopened: !thoughtOpening.test(text) };
  const start = text.trimStart().slice(0, 12).toLowerCase();
  const hidden = thoughtOpening.test(text) || ['<think>', '<thinking>', '<reasoning>', '[think]'].some(tag => start && tag.startsWith(start));
  return { text: hidden ? '' : text, hidden };
}

const abilityWords = { json_schema: /response_format|json|schema|grammar|guided/u, json_object: /response_format|json|grammar|guided/u, max_tokens: /max_tokens/u, temperature: /temperature/u,
  stream: /\bstream/u, system: /system.{0,20}(role|message|prompt)|role.{0,20}system/u };

/** Une image unie de 16 points, pour savoir si le modèle accepte les images. */
const probeImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mM4YWBAEmIY1TCqYfhqAAD1mygQuLoCUAAAAABJRU5ErkJggg==';

/**
 * Un serveur compatible avec l’API « chat/completions » d’OpenAI. Une redirection est un échec : l’adresse vient de l’exploitation,
 * jamais d’une réponse. Une option que le serveur ne connaît pas se découvre par un essai sans aucun contenu de tableau : le texte d’un
 * refus, qui peut recopier un post-it, ne décide jamais de rien.
 */
export function createChatProvider(settings, { lookup = systemLookup } = {}) {
  let learned = new Set(settings.unsupported);
  let thinks = false;
  let streamed = false;
  const secure = settings.url.protocol === 'https:';
  // Une liaison neuve à chaque demande : une liaison gardée, coupée entre-temps par le serveur, ferait échouer la suivante.
  const agent = secure
    ? new https.Agent({ keepAlive: false, maxSockets: 32, ...(settings.ca && { ca: [...tls.getCACertificates('default'), settings.ca] }) })
    : new http.Agent({ keepAlive: false, maxSockets: 32 });

  function open(method, path, body, signal) {
    const host = settings.url.hostname.replace(/^\[|\]$/gu, '');
    // Un nom passe par `lookup` ; une adresse écrite telle quelle, non.
    if (!secure && isIP(host) && !isInside(host, isIP(host))) throw new AiFailure('not_internal');
    let key;
    let extra;
    try { key = readKey(settings); extra = readHeaders(settings); } catch { throw new AiFailure('key_file'); }
    const payload = body && Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const request = (secure ? https : http).request(new URL(`${settings.url.pathname.replace(/\/$/u, '')}/${path}`, settings.url), {
        method, agent, signal, ...(!secure && { lookup: insideLookup(lookup) }),
        headers: { ...(key && { Authorization: `Bearer ${key}` }), ...extra, Accept: 'application/json, text/event-stream',
          ...(payload && { 'Content-Type': 'application/json', 'Content-Length': payload.length }) },
      }, resolve);
      request.on('error', reject);
      request.end(payload);
    });
  }

  async function readAll(response, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > limit) { response.destroy(); if (limit === errorLimit) break; throw new AiFailure('oversized'); }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** Ce que le refus du serveur veut dire. Son texte sert à choisir une raison, puis disparaît. */
  async function refusal(response) {
    const { statusCode: status } = response;
    if (status >= 300 && status < 400) { response.destroy(); return new AiFailure('redirected', status); }
    const text = (await readAll(response, errorLimit).catch(() => '')).toLowerCase();
    if (status === 401 || status === 403) return new AiFailure('key_refused', status);
    if (status === 429) return new AiFailure('provider_busy', status);
    if (/context.{0,20}(length|window|size)|maximum context|too many (input )?tokens|prompt is too long|n_ctx/u.test(text)) return new AiFailure('too_long', status);
    if (status === 404) return new AiFailure(/model/u.test(text) ? 'model_unknown' : 'path_unknown', status);
    if ([400, 422, 501].includes(status)) return Object.assign(new AiFailure('refused', status), { mentions: optionalAbilities.filter(ability => abilityWords[ability].test(text)) });
    return new AiFailure(status >= 500 ? 'provider_down' : 'refused', status);
  }

  async function* events(response) {
    const decoder = new TextDecoder();
    let pending = '';
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > rawLimit) { response.destroy(); throw new AiFailure('oversized'); }
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop();
      if (pending.length > lineLimit) { response.destroy(); throw new AiFailure('oversized'); }
      for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
    }
    if (pending.startsWith('data:')) yield pending.slice(5).trim();
  }

  function parsed(text) {
    try { return JSON.parse(text); } catch { throw new AiFailure('unreadable'); }
  }

  async function once({ messages, schema, maxTokens, temperature = 0.2, onText }, signal, without = learned) {
    const known = name => !without.has(name);
    const format = schema && (known('json_schema') ? 'json_schema' : known('json_object') ? 'json_object' : undefined);
    const asked = known('system') ? messages
      : messages.length === 1 ? messages : [{ role: 'user', content: messages.map(({ content }) => content).join('\n\n') }];
    const response = await open('POST', 'chat/completions', {
      ...settings.extraBody, model: settings.model, messages: asked, stream: known('stream'),
      [known('max_tokens') ? 'max_tokens' : 'max_completion_tokens']: maxTokens,
      ...(known('temperature') && { temperature }),
      ...(format === 'json_schema' && { response_format: { type: 'json_schema', json_schema: { name: 'reponse', strict: true, schema } } }),
      ...(format === 'json_object' && { response_format: { type: 'json_object' } }),
    }, signal);
    if (response.statusCode !== 200) throw await refusal(response);

    let text = '';
    let finish;
    let blank = 0;
    // Une réflexion peut venir sans s’annoncer, et pas à chaque réponse. Ce texte n’est sûr que si l’exploitation déclare un modèle sans réflexion,
    // si la réflexion vient d’arriver dans son propre champ, ou si sa balise de fin est passée.
    let apart = false;
    const safe = part => settings.thinkless || apart || part.unopened !== undefined;
    const shown = () => { const part = splitThinking(text); return safe(part) ? part.text : ''; };
    const add = piece => {
      if (typeof piece !== 'string' || !piece) return;
      text += piece;
      blank = piece.trim() ? 0 : blank + piece.length;
      if (text.length > textLimit) { response.destroy(); throw new AiFailure('oversized'); }
      if (blank > blankLimit) { response.destroy(); throw new AiFailure('unreadable'); }
      onText?.(shown);
    };
    const thought = part => { if (part?.reasoning || part?.reasoning_content || part?.thinking) { thinks = true; apart = true; } };
    if (/text\/event-stream/u.test(response.headers['content-type'] ?? '')) {
      streamed = true;
      let ended = false;
      for await (const data of events(response)) {
        if (data === '[DONE]') { ended = true; break; }
        if (!data) continue;
        const event = parsed(data);
        if (event?.error) throw new AiFailure('provider_down');
        const choice = event?.choices?.[0];
        thought(choice?.delta);
        add(choice?.delta?.content);
        finish = choice?.finish_reason ?? finish;
      }
      // Une liaison fermée sans fin annoncée : la réponse est coupée.
      if (!ended && !finish) finish = 'length';
    } else {
      const answer = parsed(await readAll(response, rawLimit));
      const choice = answer?.choices?.[0];
      if (!choice) throw new AiFailure('unreadable');
      streamed = false;
      thought(choice.message);
      add(choice.message?.content);
      finish = choice.finish_reason;
    }
    const part = splitThinking(text);
    if (part.unopened !== undefined || part.hidden) thinks = true;
    // Coupé avant la fin d’une réflexion possible : rien ne dit que ce texte est une réponse.
    if (finish === 'length' && !safe(part)) throw new AiFailure('cut');
    const useful = part.text.trim();
    if (!useful) throw new AiFailure(finish === 'length' ? 'cut' : 'empty');
    return { text: useful, cut: finish === 'length' };
  }

  function limited(signal) {
    const timer = AbortSignal.timeout(settings.timeoutMs);
    return { timer, signal: signal ? AbortSignal.any([signal, timer]) : timer };
  }

  async function guarded(work, outer) {
    const { timer, signal } = limited(outer);
    try { return await work(signal); }
    catch (error) {
      if (outer?.aborted) throw outer.reason;
      if (timer.aborted) throw new AiFailure('timeout');
      throw networkReason(error);
    }
  }

  /**
   * Le même genre de demande, sans contenu : tant que le serveur refuse, une option de moins. Ce qui a fini par passer est retenu ;
   * si rien ne passe, rien n’est retenu.
   */
  async function adapt({ schema }, signal) {
    const trial = { schema, maxTokens: Math.min(settings.outputTokens, 256), messages: [{ role: 'system', content: 'Tu réponds en un mot.' }, { role: 'user', content: 'Réponds « prêt ».' }] };
    const without = new Set(learned);
    for (;;) {
      try { await once(trial, signal, without); break; } catch (error) {
        const accepted = error instanceof AiFailure && ['cut', 'empty', 'unreadable'].includes(error.reason) && !error.status;
        if (accepted) break;
        if (!(error instanceof AiFailure) || error.reason !== 'refused') throw error;
        const left = ['json_schema', 'json_object', 'temperature', 'system', 'stream', 'max_tokens'].filter(ability => !without.has(ability) && (schema || !ability.startsWith('json')));
        const drop = left.find(ability => error.mentions?.includes(ability)) ?? left[0];
        if (!drop) throw error;
        without.add(drop);
      }
    }
    const changed = without.size > learned.size;
    learned = without;
    return changed;
  }

  return {
    name: settings.name, label: settings.label, timeoutMs: settings.timeoutMs, contextTokens: settings.contextTokens, outputTokens: settings.outputTokens,
    /** Ce que la dernière réponse et les refus ont appris de ce serveur. */
    traits: () => ({ without: [...learned], thinks, streamed }),
    /** La vérification repart du seul réglage. */
    forget() { learned = new Set(settings.unsupported); thinks = false; },
    complete(request, outer) {
      return guarded(async signal => {
        try { return await once(request, signal); }
        catch (error) {
          if (!(error instanceof AiFailure) || error.reason !== 'refused' || !await adapt(request, signal)) throw error;
          // L’essai sans contenu a pris du temps : les droits se relisent avant de renvoyer le texte.
          request.recheck?.();
          return once(request, signal);
        }
      }, outer);
    },
    /** Vrai si le modèle accepte une image ; aucun contenu de tableau n’est envoyé. */
    acceptsImages(outer) {
      return guarded(async signal => {
        try {
          await once({ maxTokens: Math.min(settings.outputTokens, 256), messages: [{ role: 'user', content: [{ type: 'text', text: 'Réponds « prêt ».' }, { type: 'image_url', image_url: { url: probeImage } }] }] }, signal);
          return true;
        } catch (error) {
          if (!(error instanceof AiFailure)) throw error;
          return ['cut', 'empty', 'unreadable'].includes(error.reason) && !error.status;
        }
      }, outer);
    },
    /** Les modèles annoncés et leur contexte s’il est donné, ou rien si le serveur ne les liste pas. */
    models(outer) {
      return guarded(async signal => {
        const response = await open('GET', 'models', undefined, signal);
        if (response.statusCode !== 200) {
          const failure = await refusal(response);
          if (['key_refused', 'redirected'].includes(failure.reason)) throw failure;
          return undefined;
        }
        try {
          const { data } = JSON.parse(await readAll(response, rawLimit));
          return Array.isArray(data) ? data.flatMap(entry => typeof entry?.id === 'string' ? [{ id: entry.id,
            context: [entry.max_model_len, entry.context_length, entry.context_window].find(value => Number.isSafeInteger(value) && value > 0) }] : []) : undefined;
        } catch { return undefined; }
      }, outer);
    },
    close: () => agent.destroy(),
  };
}
