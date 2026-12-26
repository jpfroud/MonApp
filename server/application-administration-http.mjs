import { diagnoseAi } from './ai/diagnose.mjs';
import { applicationAccountInput, applicationListQuery, applicationOwnerInput, applicationSettingsInput, applicationSpaceInput } from './application-administration.mjs';

/** Routes `/api/application/…`. Sans le rôle, même réponse qu’une adresse inconnue, avant de lire la demande. */
export async function answerApplicationAdministration({ request, response, url, administration, assistant, json, readJson, segment, failNotFound, principal: identify, requirePrincipalSession,
  limit, endSessions, visitorsChanged, spaceChanged }) {
  const { method } = request;
  const [section, encodedId, action, ...rest] = url.pathname.slice('/api/application/'.length).split('/');
  const listed = method === 'GET' && !encodedId && ['spaces', 'accounts', 'audit'].includes(section);
  if (rest.length || (url.search && !listed)) return failNotFound();
  const session = identify();
  if (!administration.isAdministrator(session.accountId)) return failNotFound();
  response.setHeader('Cache-Control', 'no-store');
  await limit(method === 'GET' ? 'read' : 'issue');
  const id = encodedId && segment(encodedId);
  const input = async (parse, size = 1024) => {
    const value = parse(await readJson(request, false, size));
    requirePrincipalSession(request, session);
    return value;
  };

  if (section === 'settings' && !id) {
    if (method === 'GET') return json(response, 200, { installation: administration.settings(session) });
    if (method === 'PUT') {
      const { changed, ...result } = administration.changeSettings(session, await input(applicationSettingsInput));
      if (changed) visitorsChanged();
      return json(response, 200, result);
    }
  }
  if (section === 'spaces') {
    if (!id && method === 'GET') return json(response, 200, administration.spaces(session, applicationListQuery(url.searchParams)));
    if (!id && method === 'POST') {
      const { space, ownerId } = administration.createSpace(session, await input(applicationSpaceInput));
      spaceChanged([ownerId]);
      return json(response, 201, { space });
    }
    if (id && !action && method === 'GET') return json(response, 200, administration.space(session, id));
    if (id && action === 'owner' && method === 'PUT') {
      const { space, people } = administration.assignSpace(session, id, await input(applicationOwnerInput));
      visitorsChanged();
      spaceChanged(people);
      return json(response, 200, { space });
    }
  }
  if (section === 'accounts') {
    if (!id && method === 'GET') return json(response, 200, administration.accounts(session, applicationListQuery(url.searchParams)));
    if (id && !action && method === 'GET') return json(response, 200, administration.account(session, id));
    if (id && action === 'suspension' && method === 'PUT') {
      const { changed, endedSessionHashes, state } = administration.setSuspended(session, id, await input(applicationAccountInput));
      endSessions(endedSessionHashes);
      if (changed) visitorsChanged();
      return json(response, 200, { state });
    }
    if (id && action === 'sessions' && method === 'DELETE') {
      await readJson(request, true, 256);
      requirePrincipalSession(request, session);
      const ended = administration.endSessions(session, id);
      endSessions(ended);
      return json(response, 200, { endedCount: ended.length });
    }
  }
  // Sans aucun réglage, cette rubrique n’existe pas.
  if (section === 'ai' && !id && assistant?.config.configured) {
    administration.authorize(session);
    const { settings } = assistant.config;
    if (method === 'GET') return json(response, 200, { ai: { enabled: assistant.enabled, ...(settings && { limits: settings.limits, models: Array.from(settings.models.values(), ({ name, label, url, model }) => ({ name: label ?? name, model, host: url.host, ...(name === settings.first && { first: true }) })) }) } });
    if (method === 'POST') {
      await readJson(request, true, 256);
      administration.authorize(session);
      const lifetime = new AbortController();
      const left = () => lifetime.abort(new DOMException('La demande est terminée.', 'AbortError'));
      response.once('close', left);
      try {
        const diagnosis = await diagnoseAi(assistant, lifetime.signal);
        if (response.destroyed) return undefined;
        administration.authorize(session);
        return json(response, 200, { diagnosis });
      } catch (error) {
        if (response.destroyed) return undefined;
        throw error;
      } finally { response.off('close', left); }
    }
  }
  if (section === 'audit' && !id && method === 'GET') return json(response, 200, administration.audit(session, applicationListQuery(url.searchParams)));
  return failNotFound();
}
