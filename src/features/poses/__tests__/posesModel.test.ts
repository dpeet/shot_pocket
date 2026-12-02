import { tinyManifest, tinyTags } from '../../../domain/__fixtures__/domainFixtures';
import { emptyDoc } from '../../../domain/crdt';
import { POSES_DOC_ID, UNTAGGED, projectPoses, type EffectiveTag } from '../../../domain/poses';
import {
  EVENT_SHORT_NAME,
  countLine,
  draftFromTag,
  eventShortName,
  lookChips,
  momentChips,
  movedAnnouncement,
  newShuffleSeed,
  sentenceCase,
  slugify,
  tagPatch,
  tileAccessibilityActions,
  tileAccessibilityLabel,
  tileLabel,
  toggleLook,
  viewerMeta,
  viewerPageIds,
  viewerPosition,
} from '../posesModel';

const view = projectPoses(tinyManifest, tinyTags, emptyDoc(POSES_DOC_ID), new Set(['aaaaaaaaaaaa']), { moment: null, look: null, hideUsed: false }, []);
const poseA = view.poses[0]; // couple portraits · romantic, classic · used
const poseD = view.poses[3]; // untagged

describe('slugs and labels', () => {
  it('slugifies spaces and slashes', () => {
    expect(slugify('couple portraits')).toBe('couple-portraits');
    expect(slugify('candid/movement')).toBe('candid-movement');
    expect(slugify('Wedding  party')).toBe('wedding-party');
  });

  it('sentence-cases only the first letter', () => {
    expect(sentenceCase('couple portraits')).toBe('Couple portraits');
    expect(sentenceCase('candid/movement')).toBe('Candid/movement');
  });
});

describe('chip lists', () => {
  it('has All, the vocab, then Untagged when an untagged pose exists', () => {
    const chips = momentChips(tinyTags.vocab.moments, true, null);
    expect(chips.map((c) => c.slug)).toEqual(['all', 'getting-ready', 'details', 'first-look', 'ceremony', 'family-formals', 'wedding-party', 'couple-portraits', 'reception', 'untagged']);
    expect(chips[0]).toMatchObject({ label: 'All', value: null, selected: true });
    expect(chips.at(-1)).toMatchObject({ label: 'Untagged', value: UNTAGGED, selected: false });
  });

  it('omits Untagged when there is no untagged pose and marks the selected chip', () => {
    const chips = momentChips(tinyTags.vocab.moments, false, 'ceremony');
    expect(chips.some((c) => c.slug === 'untagged')).toBe(false);
    expect(chips.filter((c) => c.selected).map((c) => c.value)).toEqual(['ceremony']);
  });

  it('builds look chips with All first', () => {
    const chips = lookChips(tinyTags.vocab.looks, 'candid/movement');
    expect(chips[0].slug).toBe('all');
    expect(chips.find((c) => c.selected)).toMatchObject({ slug: 'candid-movement', label: 'Candid/movement' });
  });
});

describe('copy', () => {
  it('derives the short event name from the seed name', () => {
    expect(eventShortName('Sam & Alex')).toBe('Sam & Alex');
    expect(eventShortName("Sam & Alex's Wedding")).toBe('Sam & Alex');
    expect(eventShortName('Sam & Alex’s Wedding')).toBe('Sam & Alex');
    expect(eventShortName('Sam & Alex Wedding')).toBe('Sam & Alex');
    expect(eventShortName('Sam & Alex — October 2026')).toBe('Sam & Alex');
    expect(eventShortName('Wedding')).toBe('Wedding');
  });

  it('formats the count line', () => {
    expect(countLine(32, 33, 'Sam & Alex')).toBe('32/33 unused · Sam & Alex');
    expect(countLine(32, 33, 'Ada & Grace')).toBe('32/33 unused · Ada & Grace');
    expect(countLine(32, 33)).toBe(`32/33 unused · ${EVENT_SHORT_NAME}`);
  });

  it('labels tiles with the moment and first look', () => {
    expect(tileLabel(poseA.tag)).toBe('Couple portraits · Romantic');
    expect(tileLabel(view.poses[2].tag)).toBe('Ceremony');
    expect(tileLabel(poseD.tag)).toBe('Untagged');
  });

  it('builds the tile accessibility label', () => {
    expect(tileAccessibilityLabel(1, poseA)).toBe('Pose 1, Couple portraits, Romantic, Classic, used');
    expect(tileAccessibilityLabel(2, view.poses[1])).toBe('Pose 2, Details, Editorial');
  });

  it('lists the sortable tile actions and announces a move', () => {
    expect(tileAccessibilityActions()).toEqual([
      { name: 'moveEarlier', label: 'Move earlier' },
      { name: 'moveLater', label: 'Move later' },
    ]);
    expect(movedAnnouncement(3, 18)).toBe('Moved to 3 of 18');
  });

  it('builds the viewer header lines', () => {
    expect(viewerPosition(6, 18)).toBe('7 / 18');
    expect(viewerMeta(poseA)).toBe('Couple portraits · used');
    expect(viewerMeta(poseD)).toBe('Untagged · unused');
  });

  it('never produces a zero shuffle seed', () => {
    expect(newShuffleSeed(() => 0)).toBe(1);
    expect(newShuffleSeed(() => 0.999999)).toBeLessThanOrEqual(2 ** 31);
  });
});

describe('viewerPageIds (D4)', () => {
  it('keeps the filtered snapshot when it contains the opened id', () => {
    expect(viewerPageIds(['b', 'a'], ['a', 'b', 'c'], 'a')).toEqual(['b', 'a']);
  });

  it('falls back to the full manifest order when the opened id is filtered out', () => {
    expect(viewerPageIds(['b'], ['a', 'b', 'c'], 'c')).toEqual(['a', 'b', 'c']);
  });
});

describe('tag editing helpers', () => {
  const tag: EffectiveTag = { moment: 'ceremony', looks: ['classic'], cue: 'hold hands', peopleCount: 2, overridden: false };

  it('caps looks at three and lets a tap deselect', () => {
    expect(toggleLook(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleLook(['a', 'b', 'c'], 'd')).toEqual(['a', 'b', 'c']);
    expect(toggleLook(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  it('writes only the changed fields', () => {
    expect(tagPatch(tag, draftFromTag(tag))).toEqual({});
    expect(tagPatch(tag, { ...draftFromTag(tag), moment: 'details' })).toEqual({ moment: 'details' });
    expect(tagPatch(tag, { ...draftFromTag(tag), looks: ['classic', 'playful'] })).toEqual({ looks: ['classic', 'playful'] });
    expect(tagPatch(tag, { ...draftFromTag(tag), cue: '  ' })).toEqual({ cue: '' });
  });

  it('does not write a null moment for an untagged pose left alone', () => {
    const untagged: EffectiveTag = { moment: null, looks: [], cue: null, peopleCount: null, overridden: false };
    expect(tagPatch(untagged, draftFromTag(untagged))).toEqual({});
  });
});
