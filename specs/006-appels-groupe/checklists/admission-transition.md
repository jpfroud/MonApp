# Checklist — Admission et préparation du tour privé

- [ ] CHK001 L’identité média est-elle définie par admission, y compris si le compte, la session, le socket et la génération coïncident ? [FR-003](../spec.md#exigences-fonctionnelles)
- [ ] CHK002 La spécification distingue-t-elle la marque de retrait, la place retenue, le ciblage exact du retrait réseau et le traitement d’une confirmation tardive ? [Contrat de transport](../contracts/transport.md)
- [ ] CHK003 Le verrou est-il défini à l’échelle du tableau et actif sur ouverture, entrée et reprise jusqu’au commit ou à l’abandon ? [FR-004](../spec.md#exigences-fonctionnelles)
- [ ] CHK004 Le contrat précise-t-il qui libère le verrou et quels droits, session et identifiants sont relus avant l’écriture du tour ? [Contrat de transport](../contracts/transport.md)
- [ ] CHK005 Une création en cours, un `404` reçu avant sa fin et sa réponse tardive ont-ils une décision explicite et un témoin ? [Recette](../quickstart.md)
- [ ] CHK006 Les critères distinguent-ils la fermeture de l’admission, la confirmation SFU et l’arrêt effectivement observé par un récepteur ? [SC-002](../spec.md#critères-de-réussite)
