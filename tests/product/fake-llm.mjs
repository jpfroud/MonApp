import { createServer } from 'node:http';

/**
 * Faux LLM compatible OpenAI, local. `answer(body, request)` rend un texte, ou `{ status, body, headers }` pour un refus, ou `{ raw }` pour
 * écrire soi-même la réponse. Chaque demande reçue est gardée dans `calls`. `traits` imite un serveur : `refuses`, les options qu’il refuse ;
 * `noStream`, il répond d’un bloc même quand on lui demande un flux ; `thinking`, où va sa réflexion (`tags`, `unopened`, `reasoning` ou
 * `reasoning_content`), sauf si `quiet(body)` dit que la demande la coupe ; `context`, le contexte annoncé.
 */
const refusals = { json_schema: body => body.response_format?.type === 'json_schema', json_object: body => body.response_format?.type === 'json_object',
  temperature: body => body.temperature !== undefined, stream: body => body.stream, max_tokens: body => body.max_tokens !== undefined, system: body => body.messages.some(({ role }) => role === 'system'),
  images: body => body.messages.some(({ content }) => Array.isArray(content)) };
export const thoughts = 'PENSEE-SECRETE {"groupes":[{"titre":"Faux","n":[1]}]}';

export async function startFakeLlm({ answer = () => 'Prêt.', models = ['petit-modele'], traits = {}, port = 0 } = {}) {
  const calls = [];
  const fake = { calls, answer, models };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    const call = { path: request.url, headers: request.headers, body, closed: false };
    calls.push(call);
    response.on('close', () => { call.closed = !response.writableFinished; });
    if (request.url.endsWith('/models')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ data: fake.models.map(id => ({ id, ...(traits.context && { max_model_len: traits.context }) })) }));
    }
    const refused = (traits.refuses ?? []).find(name => refusals[name](body));
    if (refused) {
      response.writeHead(400, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ error: { message: traits.vague ? 'Bad request' : `Unsupported: ${refused}` } }));
    }
    const result = await fake.answer(body, request);
    if (result?.raw) return result.raw(response);
    if (result?.status) {
      response.writeHead(result.status, { 'Content-Type': 'application/json', ...result.headers });
      return response.end(typeof result.body === 'string' ? result.body : JSON.stringify(result.body ?? {}));
    }
    const { text: said, finish = 'stop', delay = 0 } = typeof result === 'string' ? { text: result } : result;
    const thinking = traits.quiet?.(body) ? undefined : traits.thinking;
    // Coupé en pleine réflexion : la réponse n’est jamais venue.
    const cutThinking = finish === 'thinking';
    const text = thinking === 'tags' ? `<think>\n${thoughts}${cutThinking ? '' : `\n</think>\n\n${said}`}` : thinking === 'unopened' ? `${thoughts}${cutThinking ? '' : `\n</think>\n\n${said}`}` : cutThinking ? '' : said;
    const field = ['reasoning', 'reasoning_content'].includes(thinking) && { [thinking]: thoughts };
    const reason = cutThinking ? 'length' : finish;
    if (!body.stream || traits.noStream) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text || null, ...field }, finish_reason: reason }] }));
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (field) response.write(`data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: null, ...field } }] })}\n\n`);
    for (const piece of text.match(/[\s\S]{1,12}/gu) ?? []) {
      if (response.destroyed) return undefined;
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    }
    response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })}\n\n`);
    return response.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${server.address().port}/v1`;
  fake.close = () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); };
  return fake;
}

/** Les objets du tableau tels que le modèle les reçoit. */
export const contentsOf = body => body.messages.at(-1).content.split('\n').filter(line => line.startsWith('{"n":')).map(line => JSON.parse(line));

/** Un tri plausible, sans modèle : selon le premier mot de chaque texte. */
export function sortedByFirstWord(body) {
  const groups = new Map();
  for (const { n, texte } of contentsOf(body)) {
    const word = texte.split(/\s+/u)[0];
    groups.set(word, [...groups.get(word) ?? [], n]);
  }
  return JSON.stringify({ groupes: [...groups].map(([titre, n]) => ({ titre, n })) });
}

/** Un escalier d’objets qui repousse une zone pas à pas : le pire cas pour lui trouver une place. */
export const noteThemeStairs = count => Array.from({ length: count }, (_, index) => ({ id: `o${index}`, x: index * 60, y: index * 60, w: 100, h: 100 }));
