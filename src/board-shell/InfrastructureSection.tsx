import { ChevronDown } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';
import { encodeIcon } from '../../server/icons/png.mjs';
import type { PictogramChoice } from '../icon-library/IconBrowser';
import { useIconDrag } from '../icon-library/use-icon-drag';
import type { PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import './icons-panel.css';
import { t } from '../i18n/text.ts';

type Symbol = readonly [id: string, label: string, words: string];

/** Symboles neutres tirés de la bibliothèque d’icônes : aucun ne reprend le logo d’un fournisseur. */
const symbols: readonly Symbol[] = [
  ['server', t('Serveur'), t('machine calcul hébergement server compute vm')], ['cpu', t('Processeur'), t('calcul instance cpu compute')],
  ['container', t('Conteneur'), t('docker kubernetes container pod')], ['package', t('Paquet'), t('module artefact livraison package artifact')],
  ['lambda', t('Fonction'), t('sans serveur lambda function serverless')], ['blocks', t('Service'), t('microservice application composant service')],
  ['database', t('Base de données'), t('sql table données database')], ['hard-drive', t('Stockage'), t('disque volume objet storage disk bucket')],
  ['archive', t('Sauvegarde'), t('archive copie backup')], ['folder', t('Dossier'), t('fichiers partage folder files')],
  ['gallery-horizontal-end', t('File d’attente'), t('messages queue tampon')], ['send', t('Envoi de messages'), t('événement notification event publish')],
  ['cloud', t('Cloud'), t('nuage hébergeur internet')], ['network', t('Réseau'), t('sous-réseau topologie network subnet vpc')],
  ['router', t('Routeur'), t('box wifi router')], ['tb-load-balancer', t('Répartiteur de charge'), t('équilibreur load balancer')],
  ['brick-wall-shield', t('Pare-feu'), t('protection sécurité firewall')], ['globe', t('Internet'), t('web site domaine dns cdn')],
  ['tb-api', 'API', t('interface passerelle gateway')], ['webhook', t('Webhook'), t('rappel intégration')],
  ['shield', t('Sécurité'), t('protection security')], ['key-round', t('Clé'), t('secret accès identité key')],
  ['user', t('Utilisateur'), t('personne client compte user')], ['users', t('Groupe'), t('équipe utilisateurs users')],
  ['monitor', t('Poste de travail'), t('écran ordinateur navigateur desktop client')], ['smartphone', t('Mobile'), t('téléphone application mobile phone')],
  ['activity', t('Surveillance'), t('métriques supervision monitoring')], ['scroll-text', t('Journal'), t('logs traces audit')],
];
const color = '#243e52';
const tracings = new Map<string, string>();
let request: Promise<void> | undefined;

/** Seulement les tracés de cette liste, au lieu des huit catégories qui les contiennent. */
function load() {
  return request ??= fetch('/api/icons?ids=' + symbols.map(([id]) => id).join(','), { redirect: 'error', signal: AbortSignal.timeout(20_000) }).then(async response => {
    if (!response.ok) throw new Error(t('Symboles indisponibles.'));
    const { paths } = await response.json() as { paths: Record<string, unknown> };
    for (const [id] of symbols) if (typeof paths[id] === 'string') tracings.set(id, paths[id]);
  }).catch(error => { request = undefined; throw error; });
}

export default function InfrastructureSection({ list, query, place, surface, found }: {
  /** Volet qui défile. */
  list: RefObject<HTMLElement | null>;
  query: string;
  place: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  /** Dit au volet si la recherche trouve ici un symbole. */
  found: (any: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'waiting' | 'ready' | 'failed'>(tracings.size ? 'ready' : 'waiting');
  const shown = symbols.filter(([, label, words]) => matchesSearch(t('{label} {words} Infrastructure', { label, words }), query));
  const any = shown.length > 0, visible = any && (open || Boolean(query));
  useEffect(() => { found(any); }, [any, found]);
  useEffect(() => {
    if (!visible || state === 'ready') return;
    let active = true;
    load().then(() => { if (active) setState('ready'); }, () => { if (active) setState('failed'); });
    return () => { active = false; };
  }, [visible, state]);
  const { preview, held, handlers } = useIconDrag<Symbol>(list, ([id, label], position, commit) => {
    const path = tracings.get(id);
    return path ? place({ label, url: commit ? encodeIcon(id, path, color) : '' }, position, commit) : undefined;
  });
  const drawing = (id: string) => tracings.has(id) && <svg viewBox="0 0 24 24" width={28} height={28} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={tracings.get(id)}/></svg>;
  if (!any) return null;
  return <details className="tool-panel__section" open={open || Boolean(query) || undefined} onToggle={event => { if (!query) setOpen(event.currentTarget.open); }}>
    <summary>{t('Infrastructure')}<ChevronDown size={16} aria-hidden="true"/></summary>
    {state === 'failed' ? <p className="tool-panel__empty" role="status">{t('Symboles indisponibles. Rouvrez les formes ou rechargez la page.')}</p>
      : visible && <div className="tool-panel__grid" role="group" aria-label={t('Infrastructure')} onKeyDown={navigateChoiceGrid}>
        {shown.map(symbol => <button key={symbol[0]} type="button" aria-label={symbol[1]} title={symbol[1]} aria-disabled={!tracings.has(symbol[0]) || undefined}
          data-held={held === symbol || undefined} {...handlers(symbol)}>{drawing(symbol[0])}</button>)}
      </div>}
    <PlacementPreview surface={surface} box={preview} className="placement-preview--icon" style={{ color }}>{preview && drawing(preview.choice[0])}</PlacementPreview>
  </details>;
}
