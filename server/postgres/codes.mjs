/** Les deux erreurs d’une base distante que le serveur reconnaît. À part : ni la porte ni l’accès ne dépendent ainsi l’un de l’autre pour elles. */

/** La liaison est tombée : une écriture déjà envoyée a pu s’enregistrer ou non. La demande se refait avec le même identifiant de geste. */
export const databaseLinkLost = 'database_link_lost';
/** Un autre processus sert la base. */
export const databaseTaken = 'postgres_in_use';
