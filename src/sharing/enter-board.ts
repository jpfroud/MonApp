import { t } from '../i18n/text.ts';
type Failure = { status?: number };
const statusOf = (failure: unknown) => typeof failure === 'object' && failure !== null ? (failure as Failure).status : undefined;

/** Entrées réussies dont la page n’a pas encore pu montrer le tableau : l’avis d’arrivée les attend. */
const arrivals = new Set<string>();

/**
 * Ouvre un tableau par son adresse. Si la personne n’y a pas encore accès, ou moins que l’accès général, elle le rejoint d’abord :
 * le serveur seul décide. Sinon, le refus d’origine reste, avec la demande d’accès.
 */
export async function enterBoard<Opening extends { generalAccessRaise?: true }>(read: () => Promise<Opening>,
  join: () => Promise<{ arrived: boolean }>, visit: string): Promise<{ opening: Opening; arrived: boolean }> {
  let opening: Opening;
  try { opening = await read(); }
  catch (refusal) {
    if (statusOf(refusal) !== 404) throw refusal;
    try { if ((await join()).arrived) arrivals.add(visit); }
    catch (failure) {
      const limited = statusOf(failure) === 429;
      if (limited && refusal instanceof Error) refusal.message += t(' Trop d’essais : réessayez dans quelques minutes.');
      // Le refus d’origine garde la demande d’accès et la lecture d’un tableau archivé.
      throw limited || statusOf(failure) === 404 ? refusal : failure;
    }
    opening = await read();
  }
  if (opening.generalAccessRaise) {
    const joined = await join().then(() => true, () => false);
    if (joined) opening = await read();
  }
  return { opening, arrived: arrivals.delete(visit) };
}
