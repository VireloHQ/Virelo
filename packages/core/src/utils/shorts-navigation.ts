function positiveId(value: unknown) {
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function validateShortsSearch(input: Record<string, unknown>): { startId?: number; playlistId?: number } {
  const playlistId = positiveId(input.playlistId);
  if (playlistId !== undefined) return { playlistId };
  const startId = positiveId(input.startId);
  return startId !== undefined ? { startId } : {};
}
