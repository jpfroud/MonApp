export type NativeGridArea = { objectId: string; noteIds: string[] };

type ArchiveObject = {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  frameParentId?: string | null;
  gridArea?: { version: 1; noteIds: string[] };
};

export function normalizeNativeGridAreas(input: unknown, objects: readonly ArchiveObject[]): NativeGridArea[];
export function nativeGridAreasFromObjects(objects: readonly ArchiveObject[]): NativeGridArea[];
export function attachNativeGridAreas<T extends ArchiveObject>(objects: readonly T[], gridAreas: readonly NativeGridArea[]): T[];
export function gridAreaIds(gridAreas: readonly { objectId: string }[], objects: readonly Pick<ArchiveObject, 'id' | 'frameParentId'>[]): string[];
