/**
 * Des limites comptées une seule fois pour tous les pods, dans la base (postgres/shared.mjs) : un pod de plus ne donne aucun essai de plus.
 *
 * Un pod prend d’avance une petite part du plafond, un cinquantième, et la dépense chez lui : une limite large ne coûte qu’un aller-retour sur
 * plusieurs demandes ; une limite serrée, comme douze mots de passe, un par essai. La somme des parts ne dépasse jamais le plafond. En échange,
 * une part prise par un pod et non dépensée manque aux autres jusqu’à la fin de la fenêtre.
 * Un refus se retient jusque-là : insister ne fait plus travailler la base.
 */
import { createHmac } from 'node:crypto';

/** Au-delà, un pod oublie ses parts les plus anciennes : la base garde les comptes, et mille adresses inventées ne remplissent pas sa mémoire. */
const rememberedKeys = 20_000;

/** `secret` cache l’adresse, le compte ou l’adresse e-mail que porte une clé : la base n’en garde qu’une empreinte. */
export function createSharedLimits({ state, secret, now = () => performance.now(), most: capacity = rememberedKeys, report = error => console.error('Canevif shared limits:', error.code ?? error.name) }) {
  /**
   * Clé → { left : part prise et pas dépensée ; used : total connu, tous pods confondus ; until ; refused : à partir de combien un refus est certain ;
   * owed : déjà fait et pas encore compté dans la base ; asking : l’échange en cours, qui rend son erreur sans la lever }.
   */
  const kept = new Map();
  const digest = name => createHmac('sha256', secret).update(name).digest().subarray(0, 16);

  function held(name) {
    const entry = kept.get(name);
    if (entry && entry.until <= now() && !entry.asking) { kept.delete(name); return undefined; }
    return entry;
  }
  function opened(key, window) {
    const found = held(key);
    if (found) return found;
    for (const [old, { asking, owed }] of kept) {
      if (kept.size < capacity) break;
      if (!asking && !owed) kept.delete(old);
    }
    const entry = { left: 0, used: 0, until: now() + window, refused: Infinity, owed: 0, asking: undefined };
    kept.set(key, entry);
    return entry;
  }
  /** Un seul échange à la fois par clé. Tous ceux qui l’attendent partagent son échec : sinon chacun attendrait à son tour une base muette. */
  function exchange(entry, work) {
    const asking = work().then(() => undefined, error => error).finally(() => { if (entry.asking === asking) entry.asking = undefined; });
    entry.asking = asking;
    return asking;
  }

  /** `refuse(secondes)` rend l’erreur d’une limite atteinte. */
  function budget(name, { most, window, slice = Math.max(1, Math.floor(most / 50)), refuse }) {
    const named = id => `${name}\0${id}`;
    const denied = remaining => refuse(Math.max(1, Math.ceil(remaining / 1000)));

    async function settle(key, entry) {
      const count = Math.ceil(entry.owed);
      const asked = now();
      entry.owed = 0;
      try {
        const { used, remaining } = await state.charge(digest(key), { count, window });
        if (entry.until <= now()) Object.assign(entry, { left: 0, refused: Infinity }); // La fenêtre a tourné : ni part ni refus n’en restent.
        Object.assign(entry, { used: used + entry.owed, until: asked + remaining, refused: used >= most ? 1 : entry.refused });
      } catch (error) { entry.owed += count; throw error; } // La dette reste, et passe avant la prochaine part.
    }
    async function ask(key, entry, least) {
      // Daté du départ : la part se périme chez soi avant de se périmer dans la base, jamais après.
      const asked = now();
      const { granted, used, remaining } = await state.take(digest(key), { want: Math.min(most, Math.max(slice, least)), least, most, window });
      if (entry.until <= now()) entry.left = 0; // La fenêtre a tourné pendant la demande.
      Object.assign(entry, { left: entry.left + granted, used: used + entry.owed, until: asked + remaining, refused: granted ? Infinity : least });
    }

    /** Envoie la dette, y compris celle née pendant un échange : les autres pods doivent la voir. Un échec s’arrête là ; la prochaine demande la rejouera. */
    async function repay(key, entry) {
      while (entry.owed) {
        const mine = !entry.asking;
        const failed = await (entry.asking ?? exchange(entry, () => settle(key, entry)));
        if (failed) { if (mine) report(failed); return; }
      }
    }

    /** Attend d’avoir au moins `count` chez soi, ou refuse. Vrai s’il a fallu attendre la base : ce qui était vérifié avant doit se relire. */
    async function ready(id, count = 1) {
      if (count > most) throw denied(window);
      const key = named(id);
      let waited = false;
      for (;;) {
        const entry = opened(key, window);
        if (!entry.asking) {
          const left = Math.max(0, entry.left);
          if (!entry.owed) {
            if (left >= count) return waited;
            if (count - left >= entry.refused) throw denied(entry.until - now());
          }
          exchange(entry, () => entry.owed ? settle(key, entry) : ask(key, entry, count - left));
        }
        waited = true;
        const failed = await entry.asking;
        if (failed) throw failed;
      }
    }
    return {
      ready,
      /** Ce qui est compté, tous pods confondus, sans rien prendre : une part prise ici manquerait aux autres pods. */
      async spent(id) {
        const key = named(id);
        const known = held(key)?.used; // Déjà su ici : insister ne fait pas travailler la base.
        if (known) return known;
        return (await state.charge(digest(key), { count: 0, window })).used;
      },
      /** Dépense `count`, ou refuse. Vrai s’il a fallu attendre la base. */
      async take(id, count = 1) {
        let waited = false;
        for (;;) {
          waited = await ready(id, count) || waited;
          // Une autre demande a pu se servir entre-temps : la vérification et la dépense se suivent sans attente.
          const entry = held(named(id));
          if (!count) return waited;
          if (entry?.left >= count) { entry.left -= count; return waited; }
        }
      },
      /** Sans attendre : ce pod a de quoi compter une unité. Faux aussi quand sa part s’est périmée depuis `ready`. */
      has(id) { return held(named(id))?.left >= 1; },
      /** Sans attendre : refuse si ce pod sait qu’il ne reste rien. Avec `beyond`, seulement si le plafond est dépassé : l’atteindre est permis. */
      check(id, { beyond = false } = {}) {
        const entry = held(named(id));
        if (entry && (beyond ? entry.used > most : entry.left <= 0 && entry.used >= most)) throw denied(entry.until - now());
      },
      /** Compte ce qui vient d’être fait, sans rien refuser : la demande suivante attend ce compte et ne passe pas devant. */
      charge(id, count) {
        if (!(count > 0)) return;
        const key = named(id);
        const entry = opened(key, window);
        const own = Math.min(count, Math.max(0, entry.left));
        entry.left -= own;
        if (count === own) return;
        entry.owed += count - own;
        entry.used += count - own; // Su aussitôt chez soi, avant la réponse de la base.
        void repay(key, entry);
      },
    };
  }

  return {
    budget,
    async sweep() {
      const time = now();
      for (const [key, entry] of kept) if (entry.until <= time && !entry.asking) kept.delete(key);
      await state.sweepLimits();
    },
  };
}
