/** Mis par register.mjs à la place de server/board-desks.mjs : une base d’essai se sert dans le fil principal. Les postes s’éprouvent dans service/ et par served.sh. */
import { deskCount as asked } from '../../server/board-desks.mjs';

export * from '../../server/board-desks.mjs';
export const deskCount = env => env.CANEVIF_BOARD_DESKS === undefined ? 0 : asked(env);
