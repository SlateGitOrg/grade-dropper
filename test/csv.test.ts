import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv } from '../src/core/csv.js';
import { parseCell, parsePoints, parseScoreImport } from '../src/core/scoreImport.js';
import { makeCourse } from './helpers.js';

describe('parseCsv', () => {
  it('parses a quoted field with an embedded comma as one field', () => {
    const rows = parseCsv('s042,"Student 042, Section B",18\n');
    expect(rows).toEqual([{ line: 1, fields: ['s042', 'Student 042, Section B', '18'] }]);
  });

  it('handles doubled quotes, CRLF, embedded newlines and a missing final newline', () => {
    const rows = parseCsv('a,"say ""hi""",c\r\nd,"two\nlines",f');
    expect(rows.map((r) => r.fields)).toEqual([
      ['a', 'say "hi"', 'c'],
      ['d', 'two\nlines', 'f'],
    ]);
  });

  it('keeps empty fields and numbers lines by physical line', () => {
    const rows = parseCsv('a,b,c\n\nx,,z\n"q\nr",,\nlast,1,2');
    expect(rows.map((r) => [r.line, r.fields.length])).toEqual([
      [1, 3],
      [3, 3],
      [4, 3],
      [6, 3],
    ]);
    expect(rows[1]?.fields).toEqual(['x', '', 'z']);
  });

  it('reports an unterminated quote on the line where it opened', () => {
    const text = ['a,b', 'c,d', 'e,f', 'g,h', 'i,j', 'k,l', 'm,"oops', 'n,o'].join('\n');
    expect(() => parseCsv(text)).toThrow(CsvError);
    try {
      parseCsv(text);
    } catch (e) {
      expect((e as CsvError).line).toBe(7);
    }
  });

  it('rejects stray quotes and ragged rows with their line numbers', () => {
    expect(() => parseCsv('a,b\nc,d"e')).toThrow(/line 2.*quote inside/);
    expect(() => parseCsv('a,"b"x')).toThrow(/after closing quote/);
    expect(() => parseCsv('a,b\nc')).toThrow(/line 2: expected 2 fields/);
  });
});

describe('score import', () => {
  it('reads points, EX, blank and a late timestamp', () => {
    expect(parsePoints('18')).toBe(1800);
    expect(parsePoints('17.5')).toBe(1750);
    expect(parsePoints('17.555')).toBeNull();
    expect(parsePoints('-1')).toBeNull();
    expect(parseCell('ex')).toEqual({ status: 'excused' });
    expect(parseCell('')).toEqual({ status: 'missing' });
    expect(parseCell('45@2027-02-12T10:00:00Z')).toEqual({
      status: 'graded',
      earned: 4500,
      submittedAt: '2027-02-12T10:00:00.000Z',
    });
    expect(typeof parseCell('abc')).toBe('string');
    expect(typeof parseCell('4@never')).toBe('string');
  });

  const course = makeCourse([{ id: 'hw', weight: 100, points: [10, 10] }]);

  it('turns rows into students', () => {
    const r = parseScoreImport(
      'student,label,hw-1,hw-2\ns1,"Student 001, Section A",9,EX\ns2,Two,,7.5\n',
      course,
    );
    expect(r).toEqual({
      ok: true,
      students: [
        {
          studentId: 's1',
          label: 'Student 001, Section A',
          scores: { 'hw-1': { status: 'graded', earned: 900 }, 'hw-2': { status: 'excused' } },
        },
        {
          studentId: 's2',
          label: 'Two',
          scores: { 'hw-1': { status: 'missing' }, 'hw-2': { status: 'graded', earned: 750 } },
        },
      ],
    });
  });

  it('collects every row error with its line and imports nothing', () => {
    const r = parseScoreImport(
      'student,label,hw-1,hw-2\ns1,A,x,1\ns1,B,1,1\nbad id,C,1,1\n',
      course,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4]);
      expect(r.errors[0]?.message).toMatch(/hw-1/);
    }
  });

  it('rejects an unknown column and a bad header', () => {
    const r = parseScoreImport('id,name,hw-9\n', course);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok)
      expect(r.errors.map((e) => e.message).join(' ')).toMatch(/header.*unknown assignment "hw-9"/);
  });
});

describe('parseCsv quoted empty fields', () => {
  it('keeps a line holding only a quoted empty field as a record, unlike a blank line', () => {
    expect(parseCsv('a\n""\n\nb\n').map((r) => r.fields)).toEqual([['a'], [''], ['b']]);
    expect(parseCsv('a\n""').map((r) => r.fields)).toEqual([['a'], ['']]);
  });
});
