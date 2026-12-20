export const facilitatorLockV1 = 'sqlite-v1';
export const facilitatorLockV2 = 'sqlite-v2';
export const facilitatorLockV3 = 'sqlite-v3';

const typesByContract = Object.freeze({
  [facilitatorLockV1]: Object.freeze(['sticky']),
  [facilitatorLockV2]: Object.freeze(['sticky', 'text', 'ellipse']),
});
const rootFields = Object.freeze(['frameParentId', 'groupId']);
const prototypeFields = Object.freeze(['prototypeTargetId', 'prototypeBranch', 'prototypeControl']);

function v3Rectangle(object) {
  return object?.type === 'rect' && !Object.hasOwn(object, 'mindMapParentId')
    && prototypeFields.every(field => object[field] == null)
    && (object.opacity == null || Number.isFinite(object.opacity) && object.opacity > 0 && object.opacity <= 1)
    && ['w', 'h'].every(field => Number.isFinite(object[field]) && object[field] > 0 && object[field] <= 1e6);
}

export function isFacilitatorLockTarget(object, contract = facilitatorLockV2) {
  const existingContract = contract === facilitatorLockV3 ? facilitatorLockV2 : contract;
  return (typesByContract[existingContract].includes(object?.type) || contract === facilitatorLockV3 && v3Rectangle(object))
    && rootFields.every(field => object[field] == null)
    && (object.locked === undefined || typeof object.locked === 'boolean');
}

// The SQL payload expression and contract are internal constants, never request inputs.
export function facilitatorLockTargetSql(payload, contract) {
  const existingContract = contract === facilitatorLockV3 ? facilitatorLockV2 : contract;
  const values = typesByContract[existingContract].map(type => `'${type}'`);
  const type = `json_extract(${payload}, '$.type')`;
  const existingType = values.length === 1 ? `${type} = ${values[0]}` : `${type} IN (${values.join(', ')})`;
  // Keep the historical V2 predicate exact for existing claims while admitting autonomous rectangles.
  const targetType = contract === facilitatorLockV3 ? `(${existingType} OR (${[
    `${type} = 'rect'`,
    `json_type(${payload}, '$.mindMapParentId') IS NULL`,
    ...prototypeFields.map(field => `coalesce(json_type(${payload}, '$.${field}'), 'null') = 'null'`),
    `(coalesce(json_type(${payload}, '$.opacity'), 'null') = 'null' OR (json_type(${payload}, '$.opacity') IN ('integer', 'real') AND json_extract(${payload}, '$.opacity') > 0 AND json_extract(${payload}, '$.opacity') <= 1))`,
    ...['w', 'h'].flatMap(field => [`json_type(${payload}, '$.${field}') IN ('integer', 'real')`, `json_extract(${payload}, '$.${field}') > 0`, `json_extract(${payload}, '$.${field}') <= 1000000`]),
  ].join('\n      AND ')}))` : existingType;
  return [
    `json_type(${payload}, '$.locked') = 'true'`,
    targetType,
    ...rootFields.map(field => `coalesce(json_type(${payload}, '$.${field}'), 'null') = 'null'`),
  ].join('\n      AND ');
}
