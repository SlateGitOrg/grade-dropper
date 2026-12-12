import { compareStrategies } from '../src/core/grade.js';
import { mul, rat, toFixed2 } from '../src/core/rational.js';
import { generateFixture } from '../src/fixture/generate.js';

const { course, students } = generateFixture();
const pct = (r: Parameters<typeof toFixed2>[0]): string => toFixed2(mul(r, rat(100)));
const nameOf = new Map(course.categories.map((c) => [c.id, c.name]));

console.log(`${course.name}: ${students.length} students, seed 13`);
console.log('Students whose category score or letter changes when the best drop replaces');
console.log('dropping the lowest percentages (current grades, all values in percent):');
console.log('');
const header = ['student', 'category', 'greedy', 'optimal', 'course greedy->optimal', 'letter'];
const rows: string[][] = [];
let affected = 0;
let crossing = 0;

for (const s of students) {
  const cmp = compareStrategies(course, s.scores);
  const letterChanged = cmp.greedyLetter !== cmp.optimalLetter;
  if (cmp.categories.length === 0 && !letterChanged) continue;
  affected++;
  if (letterChanged) crossing++;
  const courseText =
    cmp.greedyPercent && cmp.optimalPercent
      ? `${toFixed2(cmp.greedyPercent)} -> ${toFixed2(cmp.optimalPercent)}`
      : 'n/a';
  const letterText = letterChanged ? `${cmp.greedyLetter} -> ${cmp.optimalLetter}` : 'same';
  for (const d of cmp.categories) {
    rows.push([
      s.label,
      nameOf.get(d.categoryId) ?? d.categoryId,
      pct(d.greedy),
      pct(d.optimal),
      courseText,
      letterText,
    ]);
  }
}

const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
const line = (cells: string[]): string =>
  cells
    .map((c, i) => c.padEnd(widths[i] ?? 0))
    .join('  ')
    .trimEnd();
console.log(line(header));
console.log(line(widths.map((w) => '-'.repeat(w))));
for (const r of rows) console.log(line(r));
console.log('');
console.log(
  `${affected} of ${students.length} students are affected; ${crossing} cross a letter boundary.`,
);
