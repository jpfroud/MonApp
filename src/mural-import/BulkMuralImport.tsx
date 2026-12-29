import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHeldAddress } from '../admin/admin-place';
import SettingsBlock from '../admin/shared';
import { ApiError, organizationsPath, request } from '../home/workspace-api';
import { Dialog } from '../ui';
import { defaultDestinations, groupMurals, planProblems, type Destination, type PlanPass, type ServerPlan } from './bulk-plan';
import { FolderInput, WorkProgress } from './FolderInput';
import { readMuralFolder, type MuralEntry, type MuralFolder } from './mural-folder';
import { prepareBoard, type PreparedBoard } from './prepare-board';
import { reportOf, saveReports } from './reports';
import './mural-import.css';
import { rich } from '../i18n/rich';
import { locale, plural, t } from '../i18n/text.ts';

type Checked = { entry: MuralEntry; emails: string[]; counts: PreparedBoard['report']['counts']; problem: string; report: string };
type Trial = { folder: MuralFolder; checked: Checked[]; plan: ServerPlan; passId: string };
type Outcome = { created: number; already: number; failed: { title: string; reason: string }[]; stopped: string };

const states = { imported: t('déjà importés'), changed: t('déjà importés, modifiés depuis dans Mural'), archived: t('déjà importés, puis archivés ici') } as const;
const shown = (count: number) => count.toLocaleString(locale);
const messageOf = (error: unknown) => error instanceof ApiError || error instanceof Error && error.name === 'Error' ? error.message : t('La réponse du serveur est indisponible.');
/** Ces refus valent pour tous les tableaux qui suivent. */
const stopping = new Set(['mural_owner_unavailable', 'mural_space_changed', 'organization_limit', 'organization_sso_required', 'forbidden', 'organization_not_found', 'space_not_found', 'membership_account_changed', 'unauthorized']);

/** Import en masse d’un dossier Mural, réservé au propriétaire de l’espace. L’essai à blanc n’écrit rien. */
export default function BulkMuralImport({ organizationId, accountId, refreshRooms }: { organizationId: string; accountId: string; refreshRooms: () => void }) {
  const path = `${organizationsPath}/${encodeURIComponent(organizationId)}`;
  const call = useCallback(<T,>(target: string, signal: AbortSignal, body: unknown) =>
    request<T>(`${path}/${target}`, signal, 'POST', body, { 'X-Canevif-Account': accountId }, 60_000), [path, accountId]);
  const [work, setWork] = useState<{ label: string; done: number; total: number } | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [archived, setArchived] = useState(false);
  const [choices, setChoices] = useState<ReadonlyMap<string, Destination>>(new Map());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [passes, setPasses] = useState<PlanPass[]>([]);
  const [undoing, setUndoing] = useState<{ pass: PlanPass; button: HTMLButtonElement } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const running = useRef<AbortController | null>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  useHeldAddress(work !== null);

  useEffect(() => {
    const reading = new AbortController();
    call<ServerPlan>('mural-import/plan', reading.signal, { murals: [] }).then(plan => { if (!reading.signal.aborted) setPasses(plan.passes); })
      .catch((failure: unknown) => { if (!reading.signal.aborted) setError(messageOf(failure)); });
    return () => { reading.abort(); running.current?.abort(); };
  }, [call]);
  useEffect(() => { if (outcome || trial) resultTitle.current?.focus(); }, [outcome, trial]);

  /** Une tâche à la fois ; « Arrêter » l’interrompt entre deux tableaux. */
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setError('');
    setNotice('');
    try { await task(controller.signal); }
    catch (failure) { if (controller.signal.aborted) setNotice(t('Arrêté : rien n’a été enregistré.')); else setError(messageOf(failure)); }
    finally { running.current = null; setWork(null); }
  }

  const planOf = (checked: readonly Checked[], signal: AbortSignal) => call<ServerPlan>('mural-import/plan', signal,
    { murals: checked.map(({ entry, emails }) => ({ id: entry.id, ...(entry.updatedOn !== undefined && { updatedOn: entry.updatedOn }), emails })) });

  const tryFolder = (files: File[]) => run(async signal => {
    setTrial(null);
    setOutcome(null);
    setChoices(new Map());
    const folder = await readMuralFolder(files);
    const checked: Checked[] = [];
    for (const entry of folder.entries) {
      setWork({ label: t('Essai à blanc'), done: checked.length, total: folder.entries.length });
      try {
        const prepared = await prepareBoard(folder, entry, signal);
        checked.push({ entry, emails: prepared.emails, counts: prepared.report.counts, problem: prepared.problem, report: reportOf(prepared) });
      } catch (failure) {
        signal.throwIfAborted();
        const problem = failure instanceof Error && failure.name === 'Error' ? failure.message : t('Contenu illisible.');
        checked.push({ entry, emails: [], counts: { imported: 0, simplified: 0, lost: 0 }, problem, report: `${entry.title}\n${problem}` });
      }
    }
    const plan = await planOf(checked, signal);
    setPasses(plan.passes);
    setTrial({ folder, checked, plan, passId: crypto.randomUUID() });
  });

  const view = useMemo(() => {
    if (!trial) return null;
    const server = new Map(trial.plan.murals.map(mural => [mural.id, mural]));
    const selected = trial.checked.filter(({ entry }) => archived || !entry.archived);
    const ready = selected.filter(({ entry, problem }) => !problem && server.get(entry.id)?.state === 'new');
    const groups = groupMurals(ready.map(({ entry }) => ({ id: entry.id, room: entry.room, owner: server.get(entry.id)!.owner })));
    const destinations = new Map([...defaultDestinations(groups, trial.plan.spaces), ...choices]);
    const known = Object.entries(states).flatMap(([state, label]) => {
      const count = selected.filter(({ entry }) => server.get(entry.id)?.state === state).length;
      return count ? [{ label, count }] : [];
    });
    const owners = new Map<string, { name: string; count: number }>();
    const strangers = new Map<string, number>();
    for (const { entry, emails } of ready) {
      const owner = server.get(entry.id)!.owner;
      if (owner) owners.set(owner.id, { name: owner.name, count: (owners.get(owner.id)?.count ?? 0) + 1 });
      else { const email = emails[0] ?? t('Sans adresse dans Mural'); strangers.set(email, (strangers.get(email) ?? 0) + 1); }
    }
    return { server, ready, groups, destinations, known, owners: [...owners.values()], strangers: [...strangers], problems: planProblems(groups, destinations, trial.plan),
      broken: selected.filter(({ entry, problem }) => problem && server.get(entry.id)?.state === 'new'), counts: ready.reduce((sum, { counts }) => ({ imported: sum.imported + counts.imported, simplified: sum.simplified + counts.simplified, lost: sum.lost + counts.lost }), { imported: 0, simplified: 0, lost: 0 }) };
  }, [trial, archived, choices]);

  const start = () => run(async signal => {
    if (!trial || !view) return;
    const groupOf = new Map(view.groups.flatMap(group => group.muralIds.map(id => [id, group] as const)));
    const going = view.ready.filter(({ entry }) => view.destinations.get(groupOf.get(entry.id)!.key) !== 'skip');
    const result: Outcome = { created: 0, already: 0, failed: [], stopped: '' };
    const access = new Map(trial.plan.spaces.map(space => [space.id, space.access]));
    const spaces = new Map<string, string>();
    try {
      for (const [index, { entry }] of going.entries()) {
        signal.throwIfAborted();
        setWork({ label: t('Import'), done: index, total: going.length });
        const to = view.destinations.get(groupOf.get(entry.id)!.key)!;
        try {
          if (to.startsWith('new:') && !spaces.has(to)) {
            const { space } = await call<{ space: { id: string } }>('spaces', signal, { name: to.slice(4), outside: true });
            spaces.set(to, space.id);
          }
          const spaceId = to === 'none' ? null : spaces.get(to) ?? to;
          const { name, scene } = await prepareBoard(trial.folder, entry, signal);
          const receipt = await call<{ created: boolean; already: boolean }>('mural-import/boards', signal, {
            passId: trial.passId, mural: { id: entry.id, ...(entry.updatedOn !== undefined && { updatedOn: entry.updatedOn }) },
            ownerId: view.server.get(entry.id)!.owner?.id ?? accountId, spaceId, spaceAccess: access.get(spaceId ?? '') ?? null, name, scene });
          result[receipt.already ? 'already' : 'created'] += 1;
        } catch (failure) {
          signal.throwIfAborted();
          if (failure instanceof ApiError && stopping.has(failure.code ?? '') || !(failure instanceof ApiError) && !(failure instanceof Error && failure.name === 'Error')) {
            result.stopped = messageOf(failure);
            break;
          }
          result.failed.push({ title: entry.title, reason: messageOf(failure) });
        }
      }
    } catch (failure) {
      if (!signal.aborted) throw failure;
      result.stopped = t('Import arrêté à votre demande.');
    }
    setOutcome(result);
    refreshRooms();
    // Relire le serveur : reprendre ou annuler part de ce qui est vraiment enregistré.
    const plan = await planOf(trial.checked, AbortSignal.timeout(60_000));
    setPasses(plan.passes);
    setChoices(new Map());
    setTrial({ ...trial, plan });
  });

  const undo = (pass: PlanPass) => run(async signal => {
    setUndoing(null);
    const { removed, kept } = await call<{ removed: number; kept: number }>('mural-import/undo', signal, { passId: pass.id });
    setNotice(`${plural(removed, '{count} tableau archivé.', '{count} tableaux archivés.', { count: shown(removed) })}${kept ? ` ${plural(kept, '{count} tableau gardé, parce que quelqu’un l’a déjà utilisé.', '{count} tableaux gardés, parce que quelqu’un les a déjà utilisés.', { count: shown(kept) })}` : ''}`);
    setOutcome(null);
    const plan = await planOf(trial?.checked ?? [], signal);
    setPasses(plan.passes);
    if (trial) setTrial({ ...trial, plan, passId: crypto.randomUUID() });
  });

  const busy = work !== null;
  const toImport = view ? view.groups.reduce((sum, { key, muralIds }) => sum + (view.destinations.get(key) === 'skip' ? 0 : muralIds.length), 0) : 0;
  return <div className="admin-section mural-import">
    <SettingsBlock title={t('Reprendre les tableaux de Mural')}>
      <p className="workspace-help">{t('L’outil d’extraction écrit vos tableaux Mural dans un dossier. Choisissez ce dossier : un essai à blanc montre ce qui sera repris, sans rien créer. Chaque tableau revient à son propriétaire s’il est déjà membre de cet espace. Aucun compte n’est créé et personne d’autre ne reçoit d’accès.')}</p>
      <FolderInput disabled={busy} choose={files => void tryFolder(files)}/>
      {work && <WorkProgress {...work} stop={() => running.current?.abort()}/>}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </SettingsBlock>

    {outcome && <SettingsBlock title={t('Résultat de l’import')} titleRef={resultTitle}>
      <p>{plural(outcome.created, '{count} tableau importé', '{count} tableaux importés', { count: shown(outcome.created) })}{outcome.already > 0 && `, ${plural(outcome.already, '{count} déjà présent', '{count} déjà présents', { count: shown(outcome.already) })}`}{outcome.failed.length > 0 && `, ${plural(outcome.failed.length, '{count} refusé', '{count} refusés', { count: shown(outcome.failed.length) })}`}.</p>
      {outcome.stopped && <p className="workspace-error" role="alert">{t('{stopped} Ce qui est importé est gardé : relancer l’import reprend le reste, sans doublon.', { stopped: outcome.stopped })}</p>}
      {outcome.failed.length > 0 && <ul className="mural-list">{outcome.failed.map(({ title, reason }, index) => <li key={index}>{rich('{title} : {reason}', { title: <bdi>{title}</bdi>, reason })}</li>)}</ul>}
    </SettingsBlock>}

    {trial && view && <SettingsBlock title={t('Essai à blanc')} titleRef={outcome ? undefined : resultTitle}>
      <dl className="mural-figures">
        <div><dt>{t('À importer')}</dt><dd>{view.ready.length.toLocaleString(locale)}</dd></div>
        {view.known.map(({ label, count }) => <div key={label}><dt>{label[0].toUpperCase() + label.slice(1)}</dt><dd>{count.toLocaleString(locale)}</dd></div>)}
        {view.broken.length > 0 && <div><dt>{t('Impossibles à reprendre')}</dt><dd>{view.broken.length.toLocaleString(locale)}</dd></div>}
      </dl>
      {view.ready.length > 0 && <p>{t('Objets repris à l’identique : {imported}. Simplifiés : {simplified}. Perdus : {lost}. Les dessins à main levée et les grilles ne sont pas repris.', { imported: shown(view.counts.imported), simplified: shown(view.counts.simplified), lost: shown(view.counts.lost) })}</p>}
      {(trial.folder.failed > 0 || trial.folder.absent > 0 || trial.folder.unreachable > 0) && <ul className="mural-list">
        {trial.folder.failed > 0 && <li>{plural(trial.folder.failed, '{count} tableau n’a pas été téléchargé : relancez l’outil d’extraction.', '{count} tableaux n’ont pas été téléchargés : relancez l’outil d’extraction.', { count: shown(trial.folder.failed) })}</li>}
        {trial.folder.unreachable > 0 && <li>{plural(trial.folder.unreachable, '{count} tableau est hors de l’accès de la personne qui a lancé l’outil. Chaque propriétaire peut lancer l’outil à son tour.', '{count} tableaux sont hors de l’accès de la personne qui a lancé l’outil. Chaque propriétaire peut lancer l’outil à son tour.', { count: shown(trial.folder.unreachable) })}</li>}
        {trial.folder.absent > 0 && <li>{plural(trial.folder.absent, '{count} tableau supprimé dans Mural depuis un passage précédent : laissés de côté.', '{count} tableaux supprimés dans Mural depuis un passage précédent : laissés de côté.', { count: shown(trial.folder.absent) })}</li>}
      </ul>}
      {trial.checked.some(({ entry }) => entry.archived) && <label className="mural-check"><input type="checkbox" checked={archived} disabled={busy} onChange={event => setArchived(event.currentTarget.checked)}/>
        {t('Reprendre aussi les tableaux archivés dans Mural ({count})', { count: trial.checked.filter(({ entry }) => entry.archived).length })}</label>}
      {view.broken.length > 0 && <details><summary>{t('Tableaux impossibles à reprendre')}</summary><ul className="mural-list">{view.broken.map(({ entry, problem }) => <li key={entry.id}>{rich('{title} : {reason}', { title: <bdi>{entry.title}</bdi>, reason: problem })}</li>)}</ul></details>}

      {view.groups.length > 0 && <>
        <h3>{t('Propriétaires')}</h3>
        <ul className="mural-list">
          {view.owners.map(({ name, count }) => <li key={name + count}>{rich('{name} : {boards}', { name: <bdi>{name}</bdi>, boards: plural(count, '{count} tableau', '{count} tableaux', { count: shown(count) }) })}</li>)}
          {view.strangers.map(([email, count]) => <li key={email}>{rich('{name} : {boards}', { name: <bdi>{email}</bdi>, boards: plural(count, '{count} tableau, sans compte dans cet espace. Vous en serez propriétaire, dans un salon à part.', '{count} tableaux, sans compte dans cet espace. Vous en serez propriétaire, dans un salon à part.', { count: shown(count) }) })}</li>)}
        </ul>
        <h3>{t('Salons')}</h3>
        <ul className="mural-rooms">{view.groups.map(group => {
          const to = view.destinations.get(group.key)!;
          const suggested = defaultDestinations([group], trial.plan.spaces.map(space => ({ ...space, people: 1 }))).get(group.key)!;
          const created = to.startsWith('new:') ? to : suggested;
          const space = trial.plan.spaces.find(({ id }) => id === to);
          return <li key={group.key}><label><span><bdi>{group.name}</bdi> <small>{plural(group.muralIds.length, '{count} tableau', '{count} tableaux', { count: shown(group.muralIds.length) })}</small></span>
            <select value={to} disabled={busy} onChange={event => { const value = event.currentTarget.value; setChoices(current => new Map(current).set(group.key, value)); }}>
              <option value={created}>{t('Créer «\u00a0{name}\u00a0»', { name: created.slice(4) })}</option>
              {trial.plan.spaces.map(({ id, name }) => <option key={id} value={id}>{t('Dans «\u00a0{name}\u00a0»', { name })}</option>)}
              <option value="none">{t('Sans salon')}</option><option value="skip">{t('Ne pas importer')}</option>
            </select></label>
            {space && space.people > 0 && <p className="mural-warning">{plural(space.people, '{count} personne a accès à ce salon et verra ces tableaux.', '{count} personnes ont accès à ce salon et verront ces tableaux.', { count: shown(space.people) })}</p>}</li>;
        })}</ul>
        {view.problems.map(problem => <p key={problem} className="workspace-error" role="alert">{problem}</p>)}
      </>}
      <div className="mural-actions">
        {view.groups.length > 0 && <button type="button" className="button button-primary" disabled={busy || view.problems.length > 0 || view.groups.every(({ key }) => view.destinations.get(key) === 'skip')}
          onClick={() => void start()}>{plural(toImport, 'Importer {count} tableau', 'Importer {count} tableaux', { count: shown(toImport) })}</button>}
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => saveReports(trial.checked.map(({ report }) => report))}>{t('Télécharger le compte rendu')}</button>
      </div>
      <p className="field-hint">{t('Le compte rendu cite les textes des tableaux : il est aussi confidentiel qu’eux.')}</p>
    </SettingsBlock>}

    {passes.length > 0 && <SettingsBlock title={t('Imports précédents')}>
      <ul className="mural-passes">{passes.map(pass => <li key={pass.id}><span>{new Date(pass.startedAt).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' })}
        <small>{plural(pass.untouched, '{boards}, dont {count} que personne n’a encore modifié', '{boards}, dont {count} que personne n’a encore modifiés', {
          boards: plural(pass.boards, '{count} tableau', '{count} tableaux', { count: shown(pass.boards) }), count: shown(pass.untouched) })}</small></span>
        <button type="button" className="button button-secondary" disabled={busy || !pass.untouched} onClick={event => setUndoing({ pass, button: event.currentTarget })}>{t('Annuler cet import')}</button></li>)}</ul>
    </SettingsBlock>}
    {undoing && <Dialog title={t('Annuler cet import ?')} icon="undo" restoreFocus={undoing.button} onClose={() => setUndoing(null)}>
      <p>{plural(undoing.pass.untouched, '{count} tableau que personne n’a modifié ni partagé sera archivé. Leur propriétaire peut les restaurer pendant 90 jours. Les autres tableaux et les salons créés restent en place.', '{count} tableaux que personne n’a modifiés ni partagés seront archivés. Leur propriétaire peut les restaurer pendant 90 jours. Les autres tableaux et les salons créés restent en place.', { count: shown(undoing.pass.untouched) })}</p>
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setUndoing(null)}>{t('Garder les tableaux')}</button>
        <button type="button" className="button button-danger" onClick={() => void undo(undoing.pass)}>{t('Annuler l’import')}</button></div>
    </Dialog>}
  </div>;
}
