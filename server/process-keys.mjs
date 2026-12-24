/**
 * Clés d’un service en marche : elles signent un aperçu, un repère de page ou un auteur, et ne sont jamais enregistrées. Le fil principal et
 * ses postes (board-desks.mjs) partagent le même secret : ce que l’un signe, un autre le relit. `label` sépare les usages.
 */
import { createHmac, randomBytes } from 'node:crypto';

export const newProcessSecret = () => randomBytes(32);
export const createProcessKeys = (secret = newProcessSecret()) => label => createHmac('sha256', secret).update(`monapp:process-key:v1\0${label}`).digest();
