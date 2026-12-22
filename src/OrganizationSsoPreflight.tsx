import { useEffect, useRef, useState, type MouseEvent } from 'react';
import SettingsBlock from './admin/shared';

const providerLabels = {
  disabled: 'Configuration requise',
  'configured-https': 'Configuré sur HTTPS',
  verified: 'Vérifié',
};
const ownerLabels = {
  'verification-required': 'Vérification requise',
  fresh: 'Vérifiée',
  expired: 'Vérification expirée',
};
const installationLabels = { 'preflight-only': 'Préparation uniquement' };
const rollbackLabels = { missing: 'Procédure à préparer', unverified: 'Procédure à vérifier' };
const scimLabels = { configured: 'Configuré', expired: 'Expiré', 'not-configured': 'Non configuré' };
const countLabels = {
  activeMembers: 'Membres actifs',
  linkedMembers: 'Membres avec identité liée',
  scimManagedActive: 'Comptes SCIM actifs',
  pendingOrganizationInvites: 'Invitations d’organisation en attente',
  pendingBoardInvites: 'Invitations de tableau en attente',
  unexpiredBoardReadGrants: 'Jetons de lecture non expirés',
};
const blockerLabels = {
  provider_disabled: 'Demandez à l’opérateur de configurer le fournisseur OIDC sur HTTPS.',
  owner_verification_required: 'Vérifiez l’identité associée à la session du propriétaire.',
  owner_verification_expired: 'Renouvelez la vérification de la session du propriétaire.',
  members_unlinked: 'Invitez les membres concernés à associer leur identité d’organisation.',
  installation_preflight_only: 'La mise en service reste à qualifier.',
  rollback_missing: 'Préparez avec l’opérateur une procédure de récupération de l’accès.',
  rollback_unverified: 'Vérifiez la procédure de récupération de l’accès avec l’opérateur.',
};
const countKeys = Object.keys(countLabels) as (keyof typeof countLabels)[];
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

type Preflight = {
  version: 1;
  mode: 'preview-only';
  provider: { status: keyof typeof providerLabels };
  owner: { status: keyof typeof ownerLabels; freshUntil: string | null };
  installation: { status: keyof typeof installationLabels };
  rollback: { status: keyof typeof rollbackLabels };
  scope: Record<keyof typeof countLabels, number> & {
    guestLinks: 'personal-only'; scimService: keyof typeof scimLabels;
  };
  blockers: (keyof typeof blockerLabels)[];
};
type Props = {
  path: string;
  request: <T>(path: string, signal?: AbortSignal) => Promise<T>;
  onVerifyIdentity?: (button: HTMLButtonElement) => void;
};

function validReport(report: Preflight | undefined): report is Preflight {
  if (report?.version !== 1 || report.mode !== 'preview-only' || !report.provider || !report.owner ||
      !report.installation || !report.rollback || !report.scope) return false;
  const { owner, scope } = report;
  return Object.hasOwn(providerLabels, report.provider.status) && Object.hasOwn(ownerLabels, owner.status) &&
    Object.hasOwn(installationLabels, report.installation.status) && Object.hasOwn(rollbackLabels, report.rollback.status) &&
    (owner.status === 'fresh' ? typeof owner.freshUntil === 'string' && Number.isFinite(Date.parse(owner.freshUntil)) : owner.freshUntil === null) &&
    scope.guestLinks === 'personal-only' && Object.hasOwn(scimLabels, scope.scimService) &&
    countKeys.every(key => Number.isSafeInteger(scope[key]) && scope[key] >= 0) &&
    Array.isArray(report.blockers) && report.blockers.every(code => Object.hasOwn(blockerLabels, code));
}

export default function OrganizationSsoPreflight({ path, request, onVerifyIdentity }: Props) {
  const current = useRef<AbortController | null>(null);
  const [report, setReport] = useState<Preflight>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => current.current?.abort(), []);

  async function check() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    setReport(undefined);
    setError(false);
    try {
      const { preflight } = await request<{ preflight?: Preflight }>(path, controller.signal);
      if (controller.signal.aborted) return;
      if (!validReport(preflight)) throw new Error('Bilan illisible.');
      setReport(preflight);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (current.current === controller) current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function verify(event: MouseEvent<HTMLButtonElement>) { onVerifyIdentity?.(event.currentTarget); }
  const needsProof = report && report.provider.status !== 'disabled' && report.owner.status !== 'fresh';
  return <SettingsBlock title="Préparer la connexion SSO">
    <div className="workspace-details-content workspace-sso-preflight">
      <p className="workspace-help">Examinez la configuration et les accès de cette organisation dans un bilan en lecture seule.</p>
      <button type="button" className="button button-secondary workspace-fit" disabled={busy} onClick={() => void check()}>
        Vérifier la préparation SSO
      </button>
      <p className={busy ? 'workspace-help' : 'sr-only'} role="status">{busy ? 'Vérification en cours…' : report ? 'Bilan de préparation disponible.' : ''}</p>
      {error && <p className="workspace-error" role="alert">Le bilan est indisponible. Relancez la vérification.</p>}
      {report && <section className="workspace-sso-preflight" aria-label="Bilan de préparation SSO">
        <dl className="workspace-sso-facts">
          <div><dt>Fournisseur SSO</dt><dd>{providerLabels[report.provider.status]}</dd></div>
          <div><dt>Session du propriétaire</dt><dd>{ownerLabels[report.owner.status]}{report.owner.freshUntil && <>
            {' jusqu’au '}<time dateTime={report.owner.freshUntil}>{dateTime.format(new Date(report.owner.freshUntil))}</time>
          </>}</dd></div>
          <div><dt>Installation</dt><dd>{installationLabels[report.installation.status]}</dd></div>
          <div><dt>Retour arrière</dt><dd>{rollbackLabels[report.rollback.status]}</dd></div>
        </dl>
        <h4>Accès concernés</h4>
        <dl className="workspace-sso-facts">
          {countKeys.map(key => <div key={key}><dt>{countLabels[key]}</dt><dd>{report.scope[key]}</dd></div>)}
          <div><dt>Liens invités des tableaux</dt><dd>Réservés aux tableaux personnels</dd></div>
          <div><dt>Service SCIM</dt><dd>{scimLabels[report.scope.scimService]}</dd></div>
        </dl>
        {report.blockers.length > 0 && <>
          <h4>Étapes à préparer</h4>
          <ul className="workspace-help workspace-sso-steps">
            {report.blockers.map(code => <li key={code}>{blockerLabels[code]}</li>)}
          </ul>
        </>}
        {needsProof && onVerifyIdentity && <button type="button" className="button button-secondary workspace-fit" onClick={verify}>
          Vérifier mon identité pour ce bilan
        </button>}
      </section>}
    </div>
  </SettingsBlock>;
}
