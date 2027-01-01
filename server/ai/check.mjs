#!/usr/bin/env node
import { createAssistant } from './assistant.mjs';
import { diagnoseAi } from './diagnose.mjs';
import { inEnglish } from '../english.mjs';
import { stopOnFormerSettings } from '../former-name.mjs';
import { heard } from '../phrase.mjs';

// `node server/ai/check.mjs`, dans le conteneur, avec les mêmes variables que Canevif. Code de sortie : 0 si l’IA est utilisable.
stopOnFormerSettings();
const assistant = createAssistant(process.env);
const said = (sent, message) => inEnglish(heard({ message, phrase: sent }));
const signs = { ok: '✓', warning: '!', error: '✗' };
const { state, steps } = await diagnoseAi(assistant);
for (const step of steps) console.log(`${signs[step.state]} ${said(step.labelPhrase, step.label)}: ${said(step.detailPhrase, step.detail)}`);
console.log({ ok: '\nAI is ready.', off: '\nAI is not set up.', error: '\nAI cannot be used.' }[state]);
assistant.close();
process.exitCode = state === 'ok' ? 0 : 1;
