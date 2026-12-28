/** Ce qu’un transfert de fichier doit tenir pour garder sa place, et ce que la page attend avant de renoncer : une seule source pour les deux. */
export const transferPace = Object.freeze({
  graceMs: 15_000, // Le temps d’ouvrir la liaison, avant d’exiger un débit.
  bytesPerSecond: 64 * 1024, // Moins de la moitié de 1 Mbit/s.
  silentMs: 30_000,
  /** En dessous, un transfert peut céder sa place quand tout est pris ; 1 Mbit/s reste au-dessus. */
  crowded: Object.freeze({ graceMs: 5_000, bytesPerSecond: 96 * 1024, silentMs: 15_000 }),
});
/** Le plus gros fichier d’un tableau. */
export const largestFile = 8 * 1024 * 1024;
/**
 * La page ne renonce qu’après le serveur, qui juge le débit : le temps du plus gros fichier au plus lent, et une marge. Un compte télécharge deux
 * fichiers à la fois, qui se partagent sa liaison.
 */
const wait = together => transferPace.graceMs + largestFile / transferPace.bytesPerSecond * together * 1000 + 7_000;
export const uploadWaitMs = wait(1);
export const downloadWaitMs = wait(2);
