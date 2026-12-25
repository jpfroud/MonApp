#!/usr/bin/env node
import { createAssistant } from './assistant.mjs';
import { diagnoseAi } from './diagnose.mjs';
import { stopOnFormerSettings } from '../former-name.mjs';

// `node server/ai/check.mjs`, dans le conteneur, avec les mêmes variables que Canevif. Code de sortie : 0 si l’IA est utilisable.
stopOnFormerSettings();
const assistant = createAssistant(process.env);
const signs = { ok: '✓', warning: '!', error: '✗' };
const { state, steps } = await diagnoseAi(assistant);
for (const step of steps) console.log(`${signs[step.state]} ${step.label} : ${step.detail}`);
console.log({ ok: '\nL’IA est prête.', off: '\nL’IA n’est pas réglée.', error: '\nL’IA n’est pas utilisable.' }[state]);
assistant.close();
process.exitCode = state === 'ok' ? 0 : 1;
