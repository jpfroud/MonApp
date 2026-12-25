/**
 * Premier rendu, sans la commande `oc` : remplace les paramètres du modèle, comme `oc process --local`.
 *   node openshift/render-template.mjs -p IMAGE_REPOSITORY=… -p IMAGE_SHA256=… -p ROUTE_HOST=… -p STORAGE_CLASS=… > monapp-resources.json
 */
import { readFileSync } from 'node:fs';
import { command, dnsName, requireShape } from './rendering.mjs';

export function renderTemplate(settings) {
  const { parameters, objects } = JSON.parse(readFileSync(new URL('./monapp-template.json', import.meta.url), 'utf8'));
  const unknown = Object.keys(settings).find(name => !parameters.some(parameter => parameter.name === name));
  requireShape(!unknown, `Paramètre inconnu : ${unknown}.`);
  const values = Object.fromEntries(parameters.map(({ name, value = '', required }) => {
    const chosen = settings[name] ?? value;
    requireShape(chosen || !required, `Paramètre requis : ${name}.`);
    return [name, chosen];
  }));
  requireShape(/^[a-f0-9]{64}$/u.test(values.IMAGE_SHA256) && dnsName.test(values.ROUTE_HOST) && dnsName.test(values.STORAGE_CLASS), 'IMAGE_SHA256 attend 64 caractères hexadécimaux ; ROUTE_HOST et STORAGE_CLASS, un nom.');
  const fill = value => typeof value === 'string' ? value.replace(/\$\{([A-Z0-9_]+)\}/gu, (_, name) => values[name])
    : Array.isArray(value) ? value.map(fill)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item)])) : value;
  return { apiVersion: 'v1', kind: 'List', metadata: {}, items: fill(objects) };
}

command(import.meta.url, { param: { type: 'string', short: 'p', multiple: true, default: [] } }, ({ param }) => {
  const entries = param.map(entry => /^([A-Z0-9_]+)=(.*)$/su.exec(entry)?.slice(1));
  requireShape(entries.every(Boolean) && new Set(entries.map(([name]) => name)).size === entries.length, 'Un paramètre s’écrit une fois, sous la forme NOM=valeur.');
  return renderTemplate(Object.fromEntries(entries));
});
