# grade-dropper

[![CI](https://github.com/SlateGitOrg/grade-dropper/actions/workflows/ci.yml/badge.svg)](https://github.com/SlateGitOrg/grade-dropper/actions/workflows/ci.yml)

![grade-dropper](assets/hero.png)

grade-dropper is a course gradebook (MongoDB, Express 5, React 19, TypeScript) that drops the k scores that maximise each student's category grade instead of the k lowest percentages. The drop is solved exactly with Dinkelbach's method on BigInt rationals and checked against brute force over every subset. Late penalties, excused work and half-graded categories follow fixed rules, and the course grade is rounded once, half-up, at the letter boundary.

## The problem

An instructor grades a 120-student course with weighted categories: homework drops its two lowest scores and quizzes drop one. The learning management system drops the lowest _percentages_. When assignments carry different points that is not the drop that maximises the category score. Take 2/10, 30/100 and 40/50 and drop one: dropping the lowest percentage (2/10) leaves 70/150 = 46.67%, while dropping 30/100 leaves 42/60 = 70.00%, a gap of 23.33 percentage points. Students who check the arithmetic dispute their grades, and late penalties, excused work and half-graded categories get handled differently from term to term.

## How it works

```mermaid
flowchart LR
    A["CSV import or<br/>inline PATCH edits"] --> B["Scores per student<br/>(integer hundredths)"]
    B --> C["Late penalty and<br/>excused filtering"]
    C --> D["Dinkelbach drop<br/>exact rationals"]
    D --> E["Weighted course grade<br/>current and projected"]
    E --> F["Round once, half-up,<br/>to a letter"]
    F --> G["Explanations and<br/>what-if answers"]
    G --> H["React gradebook"]
```

- **Scores** are stored as integer hundredths of a point, one document per student per course. An edit is a `$set` on a single path (`scores.<assignmentId>`).
- **Late penalty** (`src/core/late.ts`): days late is `ceil((submitted - due) / 24 h)` after a 15-minute grace; each day removes 10% of the earned points, capped at 50%. A per-student extension moves the due time. An assignment with no `due` never incurs a penalty, even when an entry carries a submission time.
- **Excused** items are removed before dropping, and k shrinks so at least one item is always kept.
- **Dinkelbach** (`src/core/dropK.ts`): for a trial ratio q keep the top n-k items by `earned - q * possible`, set q to the kept ratio, and stop when q no longer increases. Comparisons are exact, and ties go to the smaller assignment id so the answer is unique.
- **Current grade** renormalises category weights over the categories that have graded work. **Projected grade** counts ungraded work as zero.
- **Letters**: the weighted percent is rounded once to 2 dp, half-up, and compared with the cutoffs. 17999/200 (89.995%) becomes 90.00 and earns an A- at a 90.00 cutoff; 8999/100 (89.99%) stays a B+.
- **What-if** finds the minimum whole points on an ungraded assignment that reaches a target letter by binary search over the monotone grade function, or reports `unreachable`.

## Quick start

Requires Node 20 or newer.

```bash
npm ci
npm test            # unit, API and component tests (Mongo tests need MONGO_URL)
npm run demo        # the seeded 120-student comparison
npm run build && npm start   # http://localhost:3000, in-memory store with the demo course
npm run dev         # same server with the Vite dev middleware
```

Without `MONGO_URL` the server uses an in-memory store seeded with the demo course `demo-101`. With `MONGO_URL=mongodb://...` it uses the official driver, and the repository contract suite also runs against that server:

```bash
MONGO_URL=mongodb://localhost:27017 npm test
```

API (all under `/api/courses`):

| Method and path                                      | Purpose                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `POST /`                                             | create a course (categories, weights, drops, assignments)        |
| `POST /:id/scores/import`                            | CSV body `student,label,<assignment ids>`; merges, 422 on errors |
| `PATCH /:id/scores/:studentId/:assignmentId`         | set one cell: `{status, earned?, submittedAt?, extensionHours?}` |
| `GET /:id/grades`                                    | every student: dropped ids, category and course grades           |
| `GET /:id/students/:sid/explain`                     | kept, dropped and greedy alternative per category                |
| `GET /:id/students/:sid/what-if?assignment=&target=` | points needed for a letter, or `unreachable`                     |

In a CSV cell a number is points, `EX` is excused, blank is missing, and `45@2027-02-12T10:00:00Z` records a submission time. A re-import merges: only the assignment columns in the file are set (a blank cell there records missing), and the label is replaced; other assignments, and students absent from the file, keep their scores. Amounts in JSON are integer hundredths of a point.

## Example output

`npm run demo` generates the seeded course (seed 13) and lists every student whose category score or letter changes when the best drop replaces lowest-percentage dropping:

```text
Introductory Statistics (synthetic): 120 students, seed 13
Students whose category score or letter changes when the best drop replaces
dropping the lowest percentages (current grades, all values in percent):

student                 category  greedy  optimal  course greedy->optimal  letter
----------------------  --------  ------  -------  ----------------------  -------
Student 002, Section B  Homework  65.79   66.11    63.93 -> 64.03          same
Student 003, Section C  Homework  75.33   75.58    76.12 -> 76.19          same
Student 004, Section D  Homework  89.50   91.25    77.20 -> 77.73          same
Student 006, Section B  Homework  81.43   83.00    83.37 -> 83.84          same
...
Student 083, Section C  Homework  69.29   70.91    69.60 -> 70.09          D -> C
Student 089, Section A  Homework  80.00   81.00    79.57 -> 80.18          C+ -> B
Student 089, Section A  Quizzes   80.00   81.54    79.57 -> 80.18          C+ -> B
...
Student 112, Section D  Homework  70.00   73.07    69.12 -> 70.04          D -> C

91 of 120 students are affected; 3 cross a letter boundary.
```

The fixture is synthetic: ability-driven scores with 8% late submissions, 3% excused and 2% missing work, plus 15 planted students with a modest percentage on a 50-point homework and lower percentages on two 10-point homeworks, where lowest-percentage dropping keeps the wrong scores.

## Design decisions

- **Exact rationals instead of floats.** Scores are integer hundredths and every ratio is a BigInt fraction, so equal ratios compare equal and 89.995% is decided by the stated half-up rule, not floating-point noise. The cost is speed, which does not matter for a few dozen items per category.
- **Dinkelbach instead of enumeration.** Enumerating subsets is exponential; Dinkelbach needs only sorting passes and stays exact. Brute force is kept in the tests as the oracle (2,000 seeded instances) rather than in the product.
- **One rounding, at the boundary.** Category and course percentages stay exact until the final percent is rounded once to 2 dp. Rounding earlier would let displayed numbers disagree with the letter; the explain panel shows rounded values but never feeds them back.
- **A pure core behind repositories.** `src/core` imports nothing from the server, client, Node or React (ESLint enforces it), and the server talks to `CourseRepo` and `ScoreRepo` interfaces. The same contract suite runs on the memory implementation always and on MongoDB when `MONGO_URL` is set.
- **Known limitation: the MongoDB adapter has not been run against a server by the author.** It typechecks and `npm test` runs its contract suite only when `MONGO_URL` is set, so treat it as untested until you have run `MONGO_URL=... npm test` yourself.
- **Ungraded work is a mode, not a guess.** The current grade ignores ungraded items; the projected grade counts them as zero. What-if uses the current grade with an on-time submission, so its answer does not depend on other missing work.

## Testing

`npm test` runs 76 tests (plus 5 MongoDB contract tests that are skipped without `MONGO_URL`): rational arithmetic and rounding, `bestDrop` against brute force on 2,000 seeded instances, the hand-built 23.33-point case, late penalties, excused handling, letter boundaries, the current and projected grade, what-if, the RFC 4180 parser and import errors, the seeded fixture (including a brute-force recomputation that finds all 15 planted students), the repository contract, the HTTP API with supertest, and the `Gradebook`, `StudentExplain` and `WhatIfForm` components in jsdom with a mocked `fetch`.

```bash
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
```

## Project layout

```text
src/core/       rational.ts, dropK.ts, late.ts, grade.ts, csv.ts, scoreImport.ts, types.ts
src/fixture/    generate.ts (seeded course and students)
src/server/     app.ts, schemas.ts, wire.ts, main.ts, repo/ (types, memory, mongo)
src/client/     Gradebook.tsx, StudentExplain.tsx, WhatIfForm.tsx, App.tsx, main.tsx
scripts/        demo.ts
test/           unit, API and component tests, repository contract suite
```

## License

MIT
