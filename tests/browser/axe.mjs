import { AxeBuilder } from '@axe-core/playwright';

/**
 * Le Firefox des essais tombe quand deux mondes lisent `ariaLabelledByElements` du même élément : les recherches de Playwright par rôle ou par
 * libellé le font depuis le leur, axe depuis la page. Une section et son titre suffisent, sans Canevif ni axe (`axe-firefox.spec.mjs`).
 * Axe retrouve donc ici les mêmes éléments d’après l’attribut. Toutes ses règles restent jouées.
 */
function readLabelsFromAttribute() {
  const property = 'ariaLabelledByElements';
  const native = Object.getOwnPropertyDescriptor(Element.prototype, property);
  if (!navigator.userAgent.includes('Firefox/') || !native?.get || native.get.fromAttribute) return;
  function get() {
    const ids = this.getAttribute('aria-labelledby');
    if (ids === null) return null;
    // Un attribut vide peut cacher des éléments désignés par script : seule la lecture d’origine les connaît.
    if (!ids.trim()) return native.get.call(this);
    const root = this.getRootNode();
    return ids.trim().split(/\s+/u).map(id => root.getElementById?.(id)).filter(Boolean);
  }
  get.fromAttribute = true;
  Object.defineProperty(Element.prototype, property, { ...native, get });
}

export default class extends AxeBuilder {
  script() { return `(${readLabelsFromAttribute})();\n${super.script()}`; }
}
