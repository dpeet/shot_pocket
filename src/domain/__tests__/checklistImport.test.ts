/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildEvent, parseChecklist } from '../checklistImport';

const repoRoot = join(__dirname, '..', '..', '..');
const mdPath = join(repoRoot, 'docs/reference/the couple Wedding Schedule and Shots.md');
const extrasPath = join(repoRoot, 'content/events/sample-event/extras.md');
const mainMd = readFileSync(mdPath, 'utf8');
const extrasMd = readFileSync(extrasPath, 'utf8');

const main = parseChecklist(mainMd, 'jn.md');
const extras = parseChecklist(extrasMd, 'extras.md');
const item = (parsed: typeof main, id: string) => parsed.items.find((candidate) => candidate.id === id);
const list = (parsed: typeof main, id: string) => parsed.lists.find((candidate) => candidate.id === id);
const count = (parsed: typeof main, listId: string) =>
  parsed.items.filter((candidate) => candidate.listId === listId).length;

describe('parseChecklist on the real the couple file', () => {
  it('finds 51 appendix items split A=15, B=11, P=15, C=10', () => {
    expect(main.items).toHaveLength(51);
    expect([count(main, 'A'), count(main, 'B'), count(main, 'P'), count(main, 'C')]).toEqual([15, 11, 15, 10]);
    expect(main.lists.map((l) => l.id)).toEqual(['A', 'B', 'P', 'C']);
  });

  it('uses the fixed list titles', () => {
    expect(list(main, 'A')?.title).toBe('Bride-side photos');
    expect(list(main, 'B')?.title).toBe('Groom-side photos');
    expect(list(main, 'P')?.title).toBe('Ceremony shots');
    expect(list(main, 'C')?.title).toBe('Combined family photos');
  });

  it('reads when and where from the meta line', () => {
    expect(list(main, 'A')).toMatchObject({ when: '1:00', where: 'the venue' });
    expect(list(main, 'B')).toMatchObject({ when: '2:00', where: 'the venue' });
    expect(list(main, 'P')).toMatchObject({ when: '4:00', where: 'the venue' });
    expect(list(main, 'C')).toMatchObject({ when: '4:35', where: 'the venue' });
  });

  it('keeps the sentence after the meta line as the note', () => {
    expect(list(main, 'C')?.note).toBe('Every photo includes Guest.');
    expect(list(main, 'P')?.note).toBe(
      'Partner A waits in the car and runs across the field once Partner B has walked down the aisle.',
    );
    expect(list(main, 'A')?.note).toBeNull();
    expect(list(main, 'B')?.note).toBeNull();
  });

  it('splits label and people at the first colon', () => {
    expect(item(main, 'A12')).toMatchObject({
      label: 'Matron of honor',
      people: 'Guest',
      order: 12,
      listId: 'A',
      examplePoseIds: [],
    });
    expect(item(main, 'A0')).toMatchObject({ label: 'Bride portraits', people: null, order: 0 });
    expect(item(main, 'A14')?.people).toBe('Guest, Guest, Guest, Guest, Guest');
    expect(item(main, 'C9')).toMatchObject({ label: 'Bridesmaids and Groomsmen' });
    expect(item(main, 'C10')).toMatchObject({ label: 'Full wedding party' });
    expect(item(main, 'P7')).toMatchObject({ label: 'Guest (flower girl)', people: null });
    expect(item(main, 'P3')).toMatchObject({ label: 'Groomsmen', people: 'Guest, Guest, Guest' });
    expect(item(main, 'B10')?.people).toBe('Guest, Guest, Guest, Guest');
  });
});

describe('parseChecklist on extras.md', () => {
  it('parses X1..X12 under a note-only list header', () => {
    expect(extras.items.map((i) => i.id)).toEqual(Array.from({ length: 12 }, (_, n) => `X${n + 1}`));
    expect(list(extras, 'X')).toMatchObject({
      title: 'Details & moments',
      note: 'From the day schedule',
      when: null,
      where: null,
      order: 4,
    });
    expect(item(extras, 'X8')?.people).toBe('Partner A & Guest');
    expect(item(extras, 'X12')).toMatchObject({ label: 'Private dance', order: 10.5 });
  });
});

describe('buildEvent', () => {
  const event = buildEvent('sample-event', { name: 'Guest', date: 'the wedding date' }, [
    { md: mainMd, source: 'jn.md' },
    { md: extrasMd, source: 'extras.md' },
  ]);

  it('totals 63 items and orders the lists A, B, P, C, X', () => {
    expect(event.items).toHaveLength(63);
    expect(event.lists.map((l) => [l.id, l.order])).toEqual([
      ['A', 1],
      ['B', 2],
      ['P', 2.5],
      ['C', 3],
      ['X', 4],
    ]);
    expect(event).toMatchObject({ schemaVersion: 1, eventId: 'sample-event', name: 'Guest' });
  });

  it('rejects a list repeated across files', () => {
    const clash = '# A\n\nnote\n\n- [ ] **A1** · clash\n';
    const parts = [
      { md: mainMd, source: 'jn.md' },
      { md: clash, source: 'clash.md' },
    ];
    expect(() => buildEvent('e', { name: 'n', date: 'd' }, parts)).toThrow(/clash\.md: duplicate list A/);
  });
});

describe('parseChecklist errors name the 1-based line', () => {
  const parse = (md: string) => () => parseChecklist(md, 'doc.md');

  it('duplicate item id points at the second occurrence', () => {
    const md = ['# X', '', 'note', '', '- [ ] **X1** · a', '- [ ] **X1** · b'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:6: duplicate item id X1/);
  });

  it('bullet before any list heading', () => {
    const md = ['intro', '', '- [ ] **A1** · early', '', '# **APPENDIX A: X**'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:3: /);
  });

  it('empty doc reports line 1', () => {
    expect(parse('')).toThrow(/^doc\.md:1: /);
  });

  it('doc with no lists reports line 1', () => {
    expect(parse('just prose\n\nmore prose')).toThrow(/^doc\.md:1: /);
  });

  it('unrecognized line inside a list', () => {
    const md = ['# X', '', 'note', '', '- [ ] **X1** · a', 'stray text'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:6: unrecognized line/);
  });

  it('item id letter differs from the list id', () => {
    const md = ['# X', '', 'note', '- [ ] **B1** · a'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:4: /);
  });

  it('duplicate list heading points at the second heading', () => {
    const md = ['# X', 'note', '- [ ] **X1** · a', '', '# X', 'note', '- [ ] **X2** · b'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:5: duplicate list heading X/);
  });

  it('list with zero items points at its heading, raised when the next heading closes it', () => {
    const md = ['intro', '# **APPENDIX A: BRIDE**', 'note', '', '# **APPENDIX D: LOCATIONS**'].join('\n');
    expect(parse(md)).toThrow(/^doc\.md:2: list A has no items/);
  });

  it('list with zero items at end of file', () => {
    expect(parse('# X\n\nnote\n')).toThrow(/^doc\.md:1: list X has no items/);
  });
});
