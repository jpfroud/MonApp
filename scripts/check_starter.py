#!/usr/bin/env python3
"""Structure attendue du dépôt. Ne prouve pas que le produit est prêt."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = [
    '.agents/skills/starter-bootstrap/SKILL.md','.agents/skills/starter-resume/SKILL.md',
    '.claude/skills/starter-bootstrap/SKILL.md','.claude/skills/starter-resume/SKILL.md',
    'docs/engineering/active-profile.md','docs/engineering/codex.md',
    'README.md','README.fr.md','README.en.md','CHANGELOG.md','CONTRIBUTING.md','SECURITY.md','CODE_OF_CONDUCT.md','LICENSE','THIRD-PARTY-NOTICES.txt',
    'docs/README.md','docs/utilisation.md','docs/user-guide.md','docs/interne/README.md','docs/interne/en-attente.md','AGENTS.md','CLAUDE.md',
    'starter.project.json','.claude/settings.json','.claude/hooks/enterprise-context.cjs',
    '.claude/skills/enterprise-bootstrap/SKILL.md','.claude/skills/enterprise-resume/SKILL.md',
    '.claude/agents/enterprise-reviewer.md','.claude/agents/enterprise-security-reviewer.md',
    'docs/engineering/constitution.md','docs/engineering/bootstrap.md','docs/engineering/workflow.md',
    'docs/engineering/ci-contract.md','docs/engineering/profiles.md',
    'docs/interne/brief.md','docs/interne/decisions.md','docs/architecture/overview.md','docs/adr/0000-template.md',
    'docs/security/policy.md','docs/security/threat-model.md','docs/security/controls.md',
    'docs/operations/runbook.md','docs/operations/installation.md','docs/operations/installation.fr.md','docs/quality/definition-of-done.md','docs/quality/release-checklist.md',
    'docs/interne/plan-en-cours.md','specs/README.md',
    '.github/workflows/starter-checks.yml','.github/dependabot.yml','scripts/check_ci_gate.py',
    'scripts/test_hook.cjs',
]

def check(root=ROOT):
    errors = [f'Missing or empty: {name}' for name in REQUIRED if not (root/name).is_file() or (root/name).stat().st_size == 0]
    if errors:
        return errors
    try:
        config = json.loads((root/'starter.project.json').read_text(encoding='utf-8'))
        settings = json.loads((root/'.claude/settings.json').read_text(encoding='utf-8'))
    except (ValueError, OSError) as exc:
        return [f'Invalid JSON: {exc}']
    if config.get('profile') not in ('light','production','enterprise'):
        errors.append('Unknown profile')
    if config.get('agent') not in ('codex','claude'):
        errors.append('Unknown agent')
    expected = {'light':'Light','production':'Production','enterprise':'Enterprise'}.get(config.get('profile'))
    if expected and not (root/'docs/engineering/active-profile.md').read_text(encoding='utf-8').startswith('# Active profile: '+expected+'\n'):
        errors.append('Profile mismatch')
    if '@AGENTS.md' not in (root/'CLAUDE.md').read_text(encoding='utf-8'):
        errors.append('Missing CLAUDE.md import')
    try:
        hooks = settings['hooks']['UserPromptSubmit']
        if not any(h.get('type') == 'command' and 'enterprise-context.cjs' in h.get('command','') for group in hooks for h in group['hooks']):
            errors.append('Missing enterprise-context hook')
    except (KeyError, TypeError, AttributeError):
        errors.append('Invalid UserPromptSubmit hook config')
    if settings.get('permissions',{}).get('defaultMode') == 'bypassPermissions':
        errors.append('Unsafe permission mode')
    if settings.get('disableAllHooks') is True:
        errors.append('Hooks disabled')
    return errors

if __name__ == '__main__':
    issues = check()
    if issues:
        print('\n'.join(issues))
        raise SystemExit(1)
    print('Starter structure OK — NOT a product CI, installed-tool or security certification.')
