import { isIPv6 } from 'node:net';

/** Les huit groupes d’une adresse IPv6, telle que clientAddress (public-ingress.mjs) la rend. */
function groups(address) {
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  if (tail === undefined) return left;
  const right = tail ? tail.split(':') : [];
  return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
}

/**
 * Un abonné IPv6 reçoit un /64 entier, une organisation souvent un /48 : compter par adresse ne compterait rien. En IPv4, et pour ce qui
 * n’est pas une adresse, les deux sont la valeur elle-même.
 */
export function networksOf(address) {
  if (typeof address !== 'string' || !isIPv6(address)) return { near: address, wide: address };
  const parts = groups(address);
  return { near: `${parts.slice(0, 4).join(':')}::/64`, wide: `${parts.slice(0, 3).join(':')}::/48` };
}

/** Un plafond par réseau proche et un autre, `wide`, pour le réseau large : aucun réseau ne prend la part des autres. */
export function networkBudget(limits, name, { most, wide, window, refuse }) {
  const own = limits.budget(name, { most, window, refuse });
  const around = limits.budget(`${name}:48`, { most: wide, window, refuse });
  return {
    async take(address, count) {
      const networks = networksOf(address);
      if (networks.near === networks.wide) return own.take(networks.near, count);
      around.check(networks.wide); // Déjà plein : un /64 de plus n’écrit plus rien.
      const waited = await own.take(networks.near, count);
      return await around.take(networks.wide, count) || waited;
    },
    /** Refuse si l’un des deux est plein, sans rien compter. `together` : les demandes en cours du réseau large, celle-ci comprise. */
    async ready(address, together = 1) {
      const networks = networksOf(address);
      if (networks.near !== networks.wide) await around.ready(networks.wide, together);
      await own.ready(networks.near);
    },
    charge(address, count) {
      const networks = networksOf(address);
      own.charge(networks.near, count);
      if (networks.near !== networks.wide) around.charge(networks.wide, count);
    },
    check(address, options) {
      const networks = networksOf(address);
      own.check(networks.near, options);
      if (networks.near !== networks.wide) around.check(networks.wide, options);
    },
  };
}
