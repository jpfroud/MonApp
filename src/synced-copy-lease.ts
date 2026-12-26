export function syncedCopyLeaseDuration(headers: Headers, localMaximum: number): number {
  const value = headers.get('X-Canevif-View-Lease-Ms');
  if (value === null) return localMaximum;
  if (!/^[1-9]\d{0,14}$/u.test(value)) return 0;
  return Math.min(Number(value), localMaximum);
}
