/** Les erreurs d’une base distante que le serveur reconnaît. À part : ni la porte ni l’accès ne dépendent ainsi l’un de l’autre pour elles. */

/** La liaison est tombée : une écriture déjà envoyée a pu s’enregistrer ou non. La demande se refait avec le même identifiant de geste. */
export const databaseLinkLost = 'database_link_lost';
/** Un autre processus sert la base. */
export const databaseTaken = 'postgres_in_use';
/** Ce tableau appartient à un autre pod, ou ce pod n’est plus reconnu (pods.mjs) : rien n’a été écrit, et la page doit se reconnecter. */
export const boardLeaseLost = 'board_lease_lost';
export const podLeaseLost = 'pod_lease_lost';
export const isLeaseLost = error => error?.code === boardLeaseLost || error?.code === podLeaseLost;
