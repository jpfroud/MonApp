import { ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { encodeIcon } from '../../server/icons/png.mjs';
import type { PictogramChoice } from '../icon-library/IconBrowser';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import './icons-panel.css';

type Symbol = readonly [id: string, label: string, words: string];

/** Symboles neutres tirés de la bibliothèque d’icônes : aucun ne reprend le logo d’un fournisseur. */
const symbols: readonly Symbol[] = [
  ['server', 'Serveur', 'machine calcul hébergement server compute vm'], ['cpu', 'Processeur', 'calcul instance cpu compute'],
  ['container', 'Conteneur', 'docker kubernetes container pod'], ['package', 'Paquet', 'module artefact livraison package artifact'],
  ['lambda', 'Fonction', 'sans serveur lambda function serverless'], ['blocks', 'Service', 'microservice application composant service'],
  ['database', 'Base de données', 'sql table données database'], ['hard-drive', 'Stockage', 'disque volume objet storage disk bucket'],
  ['archive', 'Sauvegarde', 'archive copie backup'], ['folder', 'Dossier', 'fichiers partage folder files'],
  ['gallery-horizontal-end', 'File d’attente', 'messages queue tampon'], ['send', 'Envoi de messages', 'événement notification event publish'],
  ['cloud', 'Cloud', 'nuage hébergeur internet'], ['network', 'Réseau', 'sous-réseau topologie network subnet vpc'],
  ['router', 'Routeur', 'box wifi router'], ['tb-load-balancer', 'Répartiteur de charge', 'équilibreur load balancer'],
  ['brick-wall-shield', 'Pare-feu', 'protection sécurité firewall'], ['globe', 'Internet', 'web site domaine dns cdn'],
  ['tb-api', 'API', 'interface passerelle gateway'], ['webhook', 'Webhook', 'rappel intégration'],
  ['shield', 'Sécurité', 'protection security'], ['key-round', 'Clé', 'secret accès identité key'],
  ['user', 'Utilisateur', 'personne client compte user'], ['users', 'Groupe', 'équipe utilisateurs users'],
  ['monitor', 'Poste de travail', 'écran ordinateur navigateur desktop client'], ['smartphone', 'Mobile', 'téléphone application mobile phone'],
  ['activity', 'Surveillance', 'métriques supervision monitoring'], ['scroll-text', 'Journal', 'logs traces audit'],
];
const color = '#243e52';
const tracings = new Map<string, string>();
let request: Promise<void> | undefined;

/** Seulement les tracés de cette liste, au lieu des huit catégories qui les contiennent. */
function load() {
  return request ??= fetch('/api/icons?ids=' + symbols.map(([id]) => id).join(','), { redirect: 'error', signal: AbortSignal.timeout(20_000) }).then(async response => {
    if (!response.ok) throw new Error('Symboles indisponibles.');
    const { paths } = await response.json() as { paths: Record<string, unknown> };
    for (const [id] of symbols) if (typeof paths[id] === 'string') tracings.set(id, paths[id]);
  }).catch(error => { request = undefined; throw error; });
}

export default function InfrastructureSection({ query, place, surface, found }: {
  query: string;
  place: PlaceChoice<PictogramChoice>;
  surface: HTMLElement | null;
  /** Dit au volet si la recherche trouve ici un symbole. */
  found: (any: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'waiting' | 'ready' | 'failed'>(tracings.size ? 'ready' : 'waiting');
  const shown = symbols.filter(([, label, words]) => matchesSearch(`${label} ${words} Infrastructure`, query));
  const any = shown.length > 0, visible = any && (open || Boolean(query));
  useEffect(() => { found(any); }, [any, found]);
  useEffect(() => {
    if (!visible || state === 'ready') return;
    let active = true;
    load().then(() => { if (active) setState('ready'); }, () => { if (active) setState('failed'); });
    return () => { active = false; };
  }, [visible, state]);
  const { preview, handlers } = usePlacementDrag<Symbol>(([id, label], position, commit) => {
    const path = tracings.get(id);
    return path ? place({ label, url: commit ? encodeIcon(id, path, color) : '' }, position, commit) : undefined;
  });
  const drawing = (id: string) => tracings.has(id) && <svg viewBox="0 0 24 24" width={28} height={28} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={tracings.get(id)}/></svg>;
  if (!any) return null;
  return <details className="tool-panel__section" open={open || Boolean(query) || undefined} onToggle={event => { if (!query) setOpen(event.currentTarget.open); }}>
    <summary>Infrastructure<ChevronDown size={16} aria-hidden="true"/></summary>
    {state === 'failed' ? <p className="tool-panel__empty" role="status">Symboles indisponibles. Rouvrez les formes ou rechargez la page.</p>
      : visible && <div className="tool-panel__grid" role="group" aria-label="Infrastructure" onKeyDown={navigateChoiceGrid}>
        {shown.map(symbol => <button key={symbol[0]} type="button" aria-label={symbol[1]} title={symbol[1]} aria-disabled={!tracings.has(symbol[0]) || undefined}
          {...handlers(symbol)}>{drawing(symbol[0])}</button>)}
      </div>}
    <PlacementPreview surface={surface} box={preview} className="placement-preview--icon" style={{ color }}>{preview && drawing(preview.choice[0])}</PlacementPreview>
  </details>;
}
