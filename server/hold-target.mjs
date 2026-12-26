/** Un objet dans une zone ou un groupe suit son ensemble : son verrou reste ouvert à tout membre. Une dépendance suit ses deux cartes. */
export function isHoldTarget(object) {
  return typeof object?.type === 'string' && object.groupId == null && object.frameParentId == null && object.cardDependency == null
    && (object.locked === undefined || typeof object.locked === 'boolean');
}
