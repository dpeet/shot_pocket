// This phone's pose order (docs/todo/pose-grid-reorder.md): a base order for the pose pool, applied before filter and shuffle.
// "Slot fill": a drag in a filtered or Hide-used view refills the positions the visible poses occupy, in their new sequence,
// because hidden poses then keep their places and the saved result is exactly what the grid showed.

/** Stored ids still in the pack, in stored order (duplicates once), then pack ids not stored, in manifest order. */
export function orderedIds(manifestIds: readonly string[], stored: readonly string[]): string[] {
  const inPack = new Set(manifestIds);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of stored) {
    if (inPack.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of manifestIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/** New full order with the slots held by `visibleIds` refilled by `newVisibleIds`, or null when the two visible sets differ. */
export function slotFill(
  fullIds: readonly string[],
  visibleIds: readonly string[],
  newVisibleIds: readonly string[],
): string[] | null {
  if (visibleIds.length !== newVisibleIds.length) return null;
  const visibleSet = new Set(visibleIds);
  if (visibleSet.size !== visibleIds.length) return null;
  const newSet = new Set(newVisibleIds);
  if (newSet.size !== newVisibleIds.length) return null;
  if (!newVisibleIds.every((id) => visibleSet.has(id))) return null;
  const fullSet = new Set(fullIds);
  if (!visibleIds.every((id) => fullSet.has(id))) return null;
  let next = 0;
  return fullIds.map((id) => (visibleSet.has(id) ? newVisibleIds[next++] : id));
}

/** One slot through the visible ids (VoiceOver Move earlier / later); null at either end or when `id` is not visible. */
export function stepVisible(
  fullIds: readonly string[],
  visibleIds: readonly string[],
  id: string,
  dir: 'earlier' | 'later',
): string[] | null {
  const index = visibleIds.indexOf(id);
  if (index === -1) return null;
  const target = dir === 'earlier' ? index - 1 : index + 1;
  if (target < 0 || target >= visibleIds.length) return null;
  const newVisible = [...visibleIds];
  [newVisible[index], newVisible[target]] = [newVisible[target], newVisible[index]];
  return slotFill(fullIds, visibleIds, newVisible);
}
