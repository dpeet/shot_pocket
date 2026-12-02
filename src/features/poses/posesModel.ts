// Pure helpers behind the Poses tab, the viewer and the tag sheet, so the copy and the chip logic are testable without rendering.
import { UNTAGGED, type EffectiveTag, type PoseView, type TagOverride } from '../../domain/poses';
import type { EventSeed } from '../../domain/types';
import { activeEventSeed } from '../../pack';

/** Short event name for one-line subtitles: strips a trailing "'s Wedding" / " Wedding" or " — …" suffix when present. */
export function eventShortName(name: string): string {
  const trimmed = name.trim();
  const short = trimmed
    .replace(/\s+[—–-]\s+.*$/, '')
    .replace(/(?:['’]s)?\s+wedding$/i, '')
    .trim();
  return short === '' ? trimmed : short;
}

// `activeEventSeed` is absent only when a screen test mocks `src/pack` with `fixturePack`.
const activeSeed = activeEventSeed as EventSeed | undefined;
export const EVENT_SHORT_NAME: string = activeSeed === undefined ? 'Sam & Alex' : eventShortName(activeSeed.name);
export const MAX_LOOKS = 3;

/** Lowercase, spaces and "/" become "-": "candid/movement" -> "candid-movement". Used in testIDs. */
export function slugify(word: string): string {
  return word.toLowerCase().replace(/[\s/]+/g, '-');
}

/** "couple portraits" -> "Couple portraits". */
export function sentenceCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export type FilterChip = { slug: string; label: string; value: string | null; selected: boolean };

/** "All", then the vocab, then "Untagged" only while an untagged pose exists. `value` null means All. */
export function momentChips(moments: readonly string[], hasUntagged: boolean, selected: string | null): FilterChip[] {
  const chips: FilterChip[] = [{ slug: 'all', label: 'All', value: null, selected: selected === null }];
  for (const moment of moments) {
    chips.push({ slug: slugify(moment), label: sentenceCase(moment), value: moment, selected: selected === moment });
  }
  if (hasUntagged) chips.push({ slug: 'untagged', label: 'Untagged', value: UNTAGGED, selected: selected === UNTAGGED });
  return chips;
}

export function lookChips(looks: readonly string[], selected: string | null): FilterChip[] {
  const chips: FilterChip[] = [{ slug: 'all', label: 'All', value: null, selected: selected === null }];
  for (const look of looks) {
    chips.push({ slug: slugify(look), label: sentenceCase(look), value: look, selected: selected === look });
  }
  return chips;
}

/** "N/M unused · <eventName>". */
export function countLine(unusedTotal: number, total: number, eventName: string = EVENT_SHORT_NAME): string {
  return `${unusedTotal}/${total} unused · ${eventName}`;
}

/** A new shuffle seed is always non-zero, because 0 means "not shuffled". */
export function newShuffleSeed(random: () => number = Math.random): number {
  return 1 + Math.floor(random() * 2 ** 31);
}

const momentLabel = (tag: EffectiveTag): string => (tag.moment === null ? 'Untagged' : sentenceCase(tag.moment));

/** Grid tile caption: the moment alone, on one 12 pt line. */
export const tileCaption = (tag: EffectiveTag): string => momentLabel(tag);

/** Moment plus first look: "Couple portraits · Romantic". */
export function tileLabel(tag: EffectiveTag): string {
  return tag.looks.length === 0 ? momentLabel(tag) : `${momentLabel(tag)} · ${sentenceCase(tag.looks[0])}`;
}

/** `position` is 1-based in the shown (filtered, maybe shuffled) order. */
export function tileAccessibilityLabel(position: number, pose: PoseView): string {
  const parts = [`Pose ${position}`, momentLabel(pose.tag), ...pose.tag.looks.map(sentenceCase)];
  if (pose.used) parts.push('used');
  return parts.join(', ');
}

/** VoiceOver actions on a sortable-grid tile: the two moves. No 'activate' entry, because Fabric turns every accessibilityActions entry into a rotor custom action (it read as a literal "activate"); double-tap goes through onAccessibilityTap. */
export function tileAccessibilityActions(): { name: string; label?: string }[] {
  return [{ name: 'moveEarlier', label: 'Move earlier' }, { name: 'moveLater', label: 'Move later' }];
}

/** Spoken after a VoiceOver move; `position` is 1-based in the shown order. */
export function movedAnnouncement(position: number, count: number): string {
  return `Moved to ${position} of ${count}`;
}

/** `index` is 0-based; shows "7 / 18". */
export function viewerPosition(index: number, count: number): string {
  return `${index + 1} / ${count}`;
}

export function viewerMeta(pose: PoseView): string {
  return `${momentLabel(pose.tag)} · ${pose.used ? 'used' : 'unused'}`;
}

/** D4: the viewer pages over the ids shown when it opened; if the opened id is not among them (cold-start reopen), the full manifest order. */
export function viewerPageIds(filteredIds: readonly string[], allIds: readonly string[], openId: string): string[] {
  return filteredIds.includes(openId) ? [...filteredIds] : [...allIds];
}

export type TagDraft = { moment: string | null; looks: string[]; cue: string };

export function draftFromTag(tag: EffectiveTag): TagDraft {
  return { moment: tag.moment, looks: [...tag.looks], cue: tag.cue ?? '' };
}

/** Tap selects or deselects; a 4th selection does nothing. */
export function toggleLook(looks: readonly string[], look: string, max: number = MAX_LOOKS): string[] {
  if (looks.includes(look)) return looks.filter((existing) => existing !== look);
  return looks.length >= max ? [...looks] : [...looks, look];
}

/** Only the fields that differ from the current effective tag; an emptied cue is written as "" (C2: "no cue"). */
export function tagPatch(current: EffectiveTag, draft: TagDraft): TagOverride {
  const patch: TagOverride = {};
  if (draft.moment !== null && draft.moment !== current.moment) patch.moment = draft.moment;
  const sameLooks = draft.looks.length === current.looks.length && draft.looks.every((look, i) => look === current.looks[i]);
  if (!sameLooks) patch.looks = draft.looks;
  const cue = draft.cue.trim();
  if (cue !== (current.cue ?? '')) patch.cue = cue;
  return patch;
}
