import { makeCtx, tinyManifest, tinySeed, tinyTags, TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { emptyDoc } from '../../../domain/crdt';
import { applySeed, projectEvent, setDeviceName, setPoseUsed, toggleDone } from '../../../domain/eventDoc';
import { POSES_DOC_ID, setTagOverride } from '../../../domain/poses';
import type { LoadedPack } from '../../../pack';
import {
  DEVICE_NAME_MAX,
  appBuildLabel,
  formatBuiltAt,
  formatEventDate,
  normalizeDeviceName,
  packStats,
  pairedDevice,
  resetCopy,
  summaryLine,
  usedInPackCount,
} from '../eventModel';

const SELF = 'd-aaaa';
const OTHER = 'd-bbbb';
const THIRD = 'd-cccc';

describe('formatEventDate', () => {
  const original = process.env.TZ;
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it.each(['America/New_York', 'UTC', 'Pacific/Auckland'])('is Sat the wedding date under TZ=%s', (tz) => {
    process.env.TZ = tz;
    expect(formatEventDate('the wedding date')).toBe('Sat the wedding date');
  });

  it('formats other dates and passes an unparseable value through', () => {
    expect(formatEventDate('2027-01-01')).toBe('Fri Jan 1, 2027');
    expect(formatEventDate('soon')).toBe('soon');
  });
});

describe('summaryLine', () => {
  const seed = { ...tinySeed, date: 'the wedding date' };

  it('counts done shots and used poses, singular only for one pose', () => {
    let doc = applySeed(null, seed);
    const ctx = makeCtx(SELF);
    const line = (): string => {
      const view = projectEvent(doc, SELF);
      return summaryLine(seed, view, usedInPackCount(view.usedPoseIds, tinyManifest));
    };
    expect(line()).toBe('Sat the wedding date · 0 / 5 shots · 0 poses used');
    doc = toggleDone(doc, ctx, 'A1').doc;
    doc = toggleDone(doc, ctx, 'A2').doc;
    doc = setPoseUsed(doc, ctx, TINY_POSE_IDS[0], true).doc;
    expect(line()).toBe('Sat the wedding date · 2 / 5 shots · 1 pose used');
    doc = setPoseUsed(doc, ctx, TINY_POSE_IDS[1], true).doc;
    doc = setPoseUsed(doc, ctx, TINY_POSE_IDS[2], true).doc;
    expect(line()).toBe('Sat the wedding date · 2 / 5 shots · 3 poses used');
  });

  it('counts only used marks on poses in the pack (a pose removed from the pack keeps its mark but is not counted)', () => {
    let doc = applySeed(null, seed);
    const ctx = makeCtx(SELF);
    doc = setPoseUsed(doc, ctx, TINY_POSE_IDS[0], true).doc;
    doc = setPoseUsed(doc, ctx, 'deadbeef0000', true).doc; // not in tinyManifest, like IMG_2587 after its removal
    const view = projectEvent(doc, SELF);
    expect(view.usedPoseIds.size).toBe(2);
    expect(usedInPackCount(view.usedPoseIds, tinyManifest)).toBe(1);
    expect(summaryLine(seed, view, usedInPackCount(view.usedPoseIds, tinyManifest))).toBe('Sat the wedding date · 0 / 5 shots · 1 pose used');
  });
});

describe('pairedDevice', () => {
  const seeded = () => applySeed(null, tinySeed);

  it('is null while only this phone and the seed have written', () => {
    let doc = seeded();
    doc = setDeviceName(doc, makeCtx(SELF), 'Devon').doc;
    expect(pairedDevice(doc, projectEvent(doc, SELF), SELF)).toBeNull();
  });

  it('picks the other device with the newest stamp and ignores this phone', () => {
    let doc = seeded();
    let wall = 1_791_000_000_000;
    const at = (): number => (wall += 1000);
    doc = setDeviceName(doc, makeCtx(OTHER, at), 'Guest').doc;
    doc = setDeviceName(doc, makeCtx(THIRD, at), 'Expo Go').doc;
    doc = setDeviceName(doc, makeCtx(SELF, at), 'Devon').doc;
    expect(pairedDevice(doc, projectEvent(doc, SELF), SELF)).toEqual({ deviceId: THIRD, name: 'Expo Go', initial: 'E' });
    // Guest writes again later, so she becomes the partner.
    doc = toggleDone(doc, makeCtx(OTHER, at), 'A1').doc;
    expect(pairedDevice(doc, projectEvent(doc, SELF), SELF)).toEqual({ deviceId: OTHER, name: 'Guest', initial: 'W' });
  });

  it('shows an unnamed device as "Unnamed phone" with a "?" disc', () => {
    let doc = seeded();
    doc = toggleDone(doc, makeCtx(OTHER), 'A1').doc;
    expect(pairedDevice(doc, projectEvent(doc, SELF), SELF)).toEqual({ deviceId: OTHER, name: 'Unnamed phone', initial: '?' });
  });

  it('upper-cases the initial of a lower-case name', () => {
    let doc = seeded();
    doc = setDeviceName(doc, makeCtx(OTHER), 'Guest').doc;
    expect(pairedDevice(doc, projectEvent(doc, SELF), SELF)?.initial).toBe('W');
  });
});

describe('packStats', () => {
  const pack: LoadedPack = { manifest: tinyManifest, tags: tinyTags, images: {}, problems: [] };
  const posesDoc = () => emptyDoc(POSES_DOC_ID);

  it('counts tagged poses from tags.json', () => {
    expect(packStats(pack, posesDoc())).toEqual({ poses: 4, tagged: 3 });
  });

  it('counts an override-only tag as tagged', () => {
    const doc = setTagOverride(posesDoc(), makeCtx(SELF), TINY_POSE_IDS[3], { moment: 'details' }).doc;
    expect(packStats(pack, doc)).toEqual({ poses: 4, tagged: 4 });
  });
});

describe('formatBuiltAt', () => {
  it('formats local date and 12-hour time', () => {
    const local = new Date(2026, 9, 8, 14, 2);
    expect(formatBuiltAt(local.toISOString())).toBe('Oct 8, 2026 · 2:02 PM');
    expect(formatBuiltAt(new Date(2026, 9, 8, 0, 5).toISOString())).toBe('Oct 8, 2026 · 12:05 AM');
    expect(formatBuiltAt(new Date(2026, 9, 8, 12, 0).toISOString())).toBe('Oct 8, 2026 · 12:00 PM');
  });

  it('shows an unparseable value as written', () => {
    expect(formatBuiltAt('later')).toBe('later');
  });
});

describe('appBuildLabel', () => {
  it('joins version and build number, with the dash when unknown', () => {
    expect(appBuildLabel('1.0.0', '2')).toBe('1.0.0 (2)');
    expect(appBuildLabel('1.0.0')).toBe('1.0.0');
    expect(appBuildLabel('0.0.3', undefined)).toBe('0.0.3');
    expect(appBuildLabel()).toBe('—');
    expect(appBuildLabel('', '2')).toBe('—');
  });
});

describe('resetCopy', () => {
  it('matches the A15 strings', () => {
    expect(resetCopy('used', 3)).toEqual({
      title: 'Clear used marks on 3 poses?',
      message: 'Every pose in the the couple pack becomes unused again, on both phones.',
      action: 'Clear used poses',
    });
    expect(resetCopy('used', 1).title).toBe('Clear used marks on 1 pose?');
    expect(resetCopy('checklist', 45)).toEqual({
      title: 'Reset checklist to original?',
      message: 'All 45 shots go back to unchecked and added shots are removed, on both phones.',
      action: 'Reset checklist',
    });
    expect(resetCopy('poseOrder', 0)).toEqual({
      title: 'Reset pose order to original?',
      message: 'Poses go back to the pack order on this phone. The other phone is not changed.',
      action: 'Reset pose order',
    });
  });
});

describe('normalizeDeviceName', () => {
  it('trims, caps at 24 characters and nulls blanks', () => {
    expect(normalizeDeviceName('  Devon  ')).toBe('Devon');
    expect(normalizeDeviceName('   ')).toBeNull();
    expect(normalizeDeviceName('')).toBeNull();
    const long = normalizeDeviceName('x'.repeat(40));
    expect(long).toBe('x'.repeat(DEVICE_NAME_MAX));
    expect(normalizeDeviceName(`${'y'.repeat(23)}   zzz`)).toBe('y'.repeat(23));
  });
});
