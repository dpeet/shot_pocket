// Pure helpers behind the Event screen, so the copy and the rules are testable without rendering.
import type { EventView } from '../../domain/eventDoc';
import { SEED_DEVICE, parseStamp } from '../../domain/hlc';
import { effectiveTag } from '../../domain/poses';
import type { CrdtDoc, EventSeed, PackManifest } from '../../domain/types';
import type { LoadedPack } from '../../pack';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** 'the wedding date' → 'Sat the wedding date'. Hand-formatted from local date parts, because `new Date('the wedding date')` parses as UTC and can land on the 9th. */
export function formatEventDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (match === null) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const weekday = WEEKDAYS[new Date(year, month, day).getDay()];
  return `${weekday} ${MONTHS[month]} ${day}, ${year}`;
}

/**
 * Used marks on poses that are in the bundled pack. A mark on a pose later removed from the pack stays stored (and
 * `clearUsedPoses` still clears it), but must not inflate the counts Devon reads (review C5 G1).
 */
export function usedInPackCount(usedPoseIds: ReadonlySet<string>, manifest: PackManifest): number {
  return manifest.images.reduce((n, image) => n + (usedPoseIds.has(image.id) ? 1 : 0), 0);
}

/** 'Sat the wedding date · 28 / 45 shots · 3 poses used' (singular only for exactly one pose); `used` from usedInPackCount. */
export function summaryLine(seed: EventSeed, event: EventView, used: number): string {
  return `${formatEventDate(seed.date)} · ${event.done} / ${event.total} shots · ${used} ${used === 1 ? 'pose' : 'poses'} used`;
}

export type PairedDevice = { deviceId: string; name: string; initial: string };

/**
 * D8: the other device whose newest non-seed stamp is the latest, because test devices, Expo Go and reinstalls leave extra
 * device ids on the relay and the most recently active one is the real partner. A device with no name shows "Unnamed phone" and "?".
 */
export function pairedDevice(eventDoc: CrdtDoc, event: EventView, selfId: string): PairedDevice | null {
  const newest = new Map<string, string>(); // deviceId → newest stamp
  for (const register of Object.values(eventDoc.registers)) {
    const parsed = parseStamp(register.t);
    if (parsed === null || parsed.deviceId === SEED_DEVICE || parsed.deviceId === selfId) continue;
    const known = newest.get(parsed.deviceId);
    // A stamp is `wall:counter:device` with fixed-width numbers, so plain string order is time order.
    if (known === undefined || register.t > known) newest.set(parsed.deviceId, register.t);
  }
  let best: { deviceId: string; stamp: string } | null = null;
  for (const [deviceId, stamp] of newest) {
    if (best === null || stamp > best.stamp) best = { deviceId, stamp };
  }
  if (best === null) return null;
  const name = (event.deviceNames[best.deviceId] ?? '').trim();
  if (name === '') return { deviceId: best.deviceId, name: 'Unnamed phone', initial: '?' };
  return { deviceId: best.deviceId, name, initial: name.charAt(0).toUpperCase() };
}

/** tagged = effective moment is not null, so an override-only tag counts. */
export function packStats(pack: LoadedPack, posesDoc: CrdtDoc): { poses: number; tagged: number } {
  let tagged = 0;
  for (const image of pack.manifest.images) {
    if (effectiveTag(image.id, pack.tags, posesDoc).moment !== null) tagged += 1;
  }
  return { poses: pack.manifest.images.length, tagged };
}

/** ISO instant → 'Oct 8, 2026 · 2:02 PM' in local time; an unparseable value is shown as written. */
export function formatBuiltAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const clock = `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${clock}`;
}

/** '1.0.0 (2)'; the em dash when the version is unknown (a Jest run, or a missing config). */
export function appBuildLabel(version?: string, buildNumber?: string): string {
  if (version === undefined || version === '') return '—';
  return buildNumber === undefined || buildNumber === '' ? version : `${version} (${buildNumber})`;
}

export const poseCount = (n: number): string => `${n} ${n === 1 ? 'pose' : 'poses'}`;

/** A15 copy for the two whole-event resets. */
export function resetCopy(kind: 'used' | 'checklist' | 'poseOrder', n: number): { title: string; message: string; action: string } {
  if (kind === 'used') {
    return {
      title: `Clear used marks on ${poseCount(n)}?`,
      message: 'Every pose in the the couple pack becomes unused again, on both phones.',
      action: 'Clear used poses',
    };
  }
  if (kind === 'poseOrder') {
    return {
      title: 'Reset pose order to original?',
      message: 'Poses go back to the pack order on this phone. The other phone is not changed.',
      action: 'Reset pose order',
    };
  }
  return {
    title: 'Reset checklist to original?',
    message: `All ${n} shots go back to unchecked and added shots are removed, on both phones.`,
    action: 'Reset checklist',
  };
}

export const DEVICE_NAME_MAX = 24;

/** Trimmed and capped at 24 characters; null when nothing is left, because a blank name is not a name. */
export function normalizeDeviceName(raw: string): string | null {
  const name = raw.trim().slice(0, DEVICE_NAME_MAX).trim();
  return name === '' ? null : name;
}
