/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildEvent, parseChecklist } from '../checklistImport';

const repoRoot = join(__dirname, '..', '..', '..');
const mdPath = join(repoRoot, 'content/events/sample/schedule.md');
const extrasPath = join(repoRoot, 'content/events/sample/extras.md');
const mainMd = readFileSync(mdPath, 'utf8');
const extrasMd = readFileSync(extrasPath, 'utf8');

const main = parseChecklist(mainMd, 'schedule.md');
const extras = parseChecklist(extrasMd, 'extras.md');
const item = (parsed: typeof main, id: string) => parsed.items.find((candidate) => candidate.id === id);
const list = (parsed: typeof main, id: string) => parsed.lists.find((candidate) => candidate.id === id);
const count = (parsed: typeof main, listId: string) =>
  parsed.items.filter((candidate) => candidate.listId === listId).length;

describe('parseChecklist on the sample schedule', () => {
  it('finds 20 appendix items split A=5, B=5, C=10', () => {
    expect(main.items).toHaveLength(20);
    expect([count(main, 'A'), count(main, 'B'), count(main, 'C')]).toEqual([5, 5, 10]);
    expect(main.lists.map((l) => l.id)).toEqual(['A', 'B', 'C']);
  });

  it('uses the fixed list titles', () => {
    expect(list(main, 'A')?.title).toBe('Bride-side photos');
    expect(list(main, 'B')?.title).toBe('Groom-side photos');
    expect(list(main, 'C')?.title).toBe('Combined family photos');
  });

  it('reads when and where from the meta line', () => {
    expect(list(main, 'A')).toMatchObject({ when: '1:00', where: 'Lakeside Lodge' });
    expect(list(main, 'B')).toMatchObject({ when: '1:45', where: 'Lakeside Lodge' });
    expect(list(main, 'C')).toMatchObject({ when: '4:30', where: 'The Garden Venue' });
  });

  it('keeps the sentence after the meta line as the note', () => {
    expect(list(main, 'C')?.note).toBe('Every photo includes Sam & Alex.');
    expect(list(main, 'A')?.note).toBeNull();
    expect(list(main, 'B')?.note).toBeNull();
  });

  it('splits label and people at the first colon', () => {
    expect(item(main, 'A2')).toMatchObject({
      label: 'Parents',
      people: "Sam's parents",
      order: 2,
      listId: 'A',
      examplePoseIds: [],
    });
    expect(item(main, 'A1')).toMatchObject({ label: 'Solo portraits', people: null, order: 1 });
    expect(item(main, 'B4')?.people).toBe("Alex's best friend");
    expect(item(main, 'C1')).toMatchObject({ label: 'Both sets of parents', people: "Sam's parents, Alex's parents" });
    expect(item(main, 'C4')).toMatchObject({ label: 'Full wedding party' });
  });
});

describe('parseChecklist on sample extras.md', () => {
  it('parses X1..X5 under a note-only list header', () => {
    expect(extras.items.map((i) => i.id)).toEqual(Array.from({ length: 5 }, (_, n) => `X${n + 1}`));
    expect(list(extras, 'X')).toMatchObject({
      title: 'Details & moments',
      note: 'From the day schedule',
      when: null,
      where: null,
      order: 4,
    });
    expect(item(extras, 'X2')?.people).toBe('Sam & Alex, officiant');
    expect(item(extras, 'X5')).toMatchObject({ label: 'Cake cutting & send-off', people: null, order: 5 });
  });

  it('applies fractional order for P list (2.5) and X12 (10.5)', () => {
    const md = [
      '## APPENDIX P: Ceremony',
      '',
      '**4:00** at [The Venue](#the-venue). Ceremony note.',
      '',
      '- [ ] **P1** · Processional: Guest A, Guest B',
      '',
      '## X',
      '',
      'Extras note',
      '',
      '- [ ] **X12** · Private dance',
    ].join('\n');
    const parsed = parseChecklist(md, 'synthetic.md');
    expect(list(parsed, 'P')).toMatchObject({ title: 'Ceremony shots', when: '4:00', where: 'The Venue', note: 'Ceremony note.', order: 2.5 });
    expect(item(parsed, 'X12')).toMatchObject({ label: 'Private dance', order: 10.5 });
  });
});

describe('buildEvent', () => {
  const event = buildEvent('sample', { name: 'Sam & Alex', date: '2027-06-12' }, [
    { md: mainMd, source: 'schedule.md' },
    { md: extrasMd, source: 'extras.md' },
  ]);

  it('totals 25 items and orders the lists A, B, C, X', () => {
    expect(event.items).toHaveLength(25);
    expect(event.lists.map((l) => [l.id, l.order])).toEqual([
      ['A', 1],
      ['B', 2],
      ['C', 3],
      ['X', 4],
    ]);
    expect(event).toMatchObject({ schemaVersion: 1, eventId: 'sample', name: 'Sam & Alex' });
  });

  it('orders synthetic lists A, B, P, C, X and places X12 between X10 and X11', () => {
    const syntheticMain = [
      '## APPENDIX A: Bride',
      '',
      '**1:00** at [The Venue](#the-venue).',
      '',
      '- [ ] **A1** · Solo portraits',
      '- [ ] **A2** · Parents: Parent One, Parent Two',
      '',
      '## APPENDIX B: Groom',
      '',
      '**1:45** at [The Venue](#the-venue).',
      '',
      '- [ ] **B1** · Best friend',
      '',
      '## APPENDIX C: Combined',
      '',
      '**4:30** at [The Venue](#the-venue).',
      '',
      '- [ ] **C1** · Both sets of parents',
      '',
      '## APPENDIX P: Ceremony',
      '',
      '**4:00** at [The Venue](#the-venue). Ceremony note.',
      '',
      '- [ ] **P1** · Processional',
      '- [ ] **P2** · First kiss',
    ].join('\n');
    const syntheticExtras = [
      '## X',
      '',
      'Extras note',
      '',
      '- [ ] **X10** · First dance',
      '- [ ] **X11** · Last dance',
      '- [ ] **X12** · Private dance',
    ].join('\n');

    const built = buildEvent('synthetic', { name: 'Couple Name', date: '2027-07-01' }, [
      { md: syntheticMain, source: 'schedule.md' },
      { md: syntheticExtras, source: 'extras.md' },
    ]);

    expect(built.lists.map((l) => [l.id, l.order])).toEqual([
      ['A', 1],
      ['B', 2],
      ['P', 2.5],
      ['C', 3],
      ['X', 4],
    ]);
    expect(built.items.map((i) => i.id)).toEqual(['A1', 'A2', 'B1', 'P1', 'P2', 'C1', 'X10', 'X12', 'X11']);
    expect(built.items.filter((i) => i.listId === 'X').map((i) => [i.id, i.order])).toEqual([
      ['X10', 10],
      ['X12', 10.5],
      ['X11', 11],
    ]);
  });

  it('rejects a list repeated across files', () => {
    const clash = '# A\n\nnote\n\n- [ ] **A1** · clash\n';
    const parts = [
      { md: mainMd, source: 'schedule.md' },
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
