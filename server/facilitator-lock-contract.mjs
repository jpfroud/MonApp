export const facilitatorLockV1 = 'sqlite-v1';
export const facilitatorLockV2 = 'sqlite-v2';

const typesByContract = Object.freeze({
  [facilitatorLockV1]: Object.freeze(['sticky']),
  [facilitatorLockV2]: Object.freeze(['sticky', 'text', 'ellipse']),
});
const rootFields = Object.freeze(['frameParentId', 'groupId']);

export function isFacilitatorLockTarget(object, contract = facilitatorLockV2) {
  return typesByContract[contract].includes(object?.type)
    && rootFields.every(field => object[field] == null)
    && (object.locked === undefined || typeof object.locked === 'boolean');
}

// The SQL payload expression and contract are internal constants, never request inputs.
export function facilitatorLockTargetSql(payload, contract) {
  const values = typesByContract[contract].map(type => `'${type}'`);
  const type = `json_extract(${payload}, '$.type')`;
  return [
    `json_type(${payload}, '$.locked') = 'true'`,
    values.length === 1 ? `${type} = ${values[0]}` : `${type} IN (${values.join(', ')})`,
    ...rootFields.map(field => `coalesce(json_type(${payload}, '$.${field}'), 'null') = 'null'`),
  ].join('\n      AND ');
}
