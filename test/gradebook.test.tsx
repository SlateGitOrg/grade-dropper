// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gradebook, cellText, entryFromInput } from '../src/client/Gradebook.js';
import { WhatIfForm } from '../src/client/WhatIfForm.js';
import { StudentExplain } from '../src/client/StudentExplain.js';
import { makeCourse } from './helpers.js';
import type { WireGrades } from '../src/server/wire.js';

const course = makeCourse([{ id: 'hw', weight: 100, drop: 1, points: [10, 100] }]);

function grades(): WireGrades {
  const summary = { percent: '70.00', letter: 'C' };
  const student = (id: string, label: string, dropped: string[]) => ({
    studentId: id,
    label,
    entries: {
      'hw-1': { status: 'graded' as const, earned: 200 },
      'hw-2': { status: 'graded' as const, earned: 3000 },
    },
    droppedIds: dropped,
    categories: [{ id: 'hw', name: 'hw', weight: 100, kept: ['hw-1'], dropped, percent: '70.00' }],
    current: summary,
    projected: summary,
  });
  return {
    course,
    students: [
      student('s1', 'Student 001, Section A', ['hw-2']),
      student('s2', 'Student 002, Section B', []),
      student('s3', 'Student 003, Section C', []),
    ],
  };
}

const json = (body: unknown, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 400, json: () => Promise.resolve(body) });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return json({ ok: true });
    if (url.endsWith('/grades')) return json(grades());
    return json({ error: 'unexpected ' + url }, false);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const cell = (name: RegExp) => screen.findByRole('gridcell', { name });

describe('Gradebook', () => {
  it('marks dropped cells with an aria-label containing "dropped" and strikes them through', async () => {
    render(<Gradebook courseId="c1" />);
    const dropped = await cell(/Student 001.*hw 2.*dropped/);
    expect(dropped).toHaveAttribute('aria-label', expect.stringContaining('dropped'));
    expect(dropped.querySelector('s')).not.toBeNull();
    const kept = await cell(/Student 001.*hw 1/);
    expect(kept.getAttribute('aria-label')).not.toContain('dropped');
  });

  it('gives every cell in a row, including Current and Projected, a gridcell role and column index', async () => {
    render(<Gradebook courseId="c1" />);
    await cell(/Student 001.*hw 1/);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-colcount', '5');
    const row = screen.getAllByRole('row')[1]!;
    const cells = within(row).getAllByRole('gridcell');
    expect(cells.map((c) => c.getAttribute('aria-colindex'))).toEqual(['2', '3', '4', '5']);
  });

  it('moves focus one student down with ArrowDown and across with ArrowRight', async () => {
    const user = userEvent.setup();
    render(<Gradebook courseId="c1" />);
    const first = await cell(/Student 001.*hw 1/);
    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(await cell(/Student 002.*hw 1/)).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(await cell(/Student 002.*hw 2/)).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowLeft}{ArrowLeft}');
    expect(await cell(/Student 001.*hw 1/)).toHaveFocus();
  });

  it('opens an editor on Enter and sends the PATCH when 18 is typed and confirmed', async () => {
    const user = userEvent.setup();
    render(<Gradebook courseId="c1" />);
    (await cell(/Student 002.*hw 1/)).focus();
    await user.keyboard('{Enter}');
    const input = await screen.findByRole('textbox', { name: /Edit hw 1 for Student 002/ });
    await user.clear(input);
    await user.type(input, '18');
    await user.keyboard('{Enter}');
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
      expect(patch?.[0]).toBe('/api/courses/c1/scores/s2/hw-1');
      expect(JSON.parse(patch?.[1].body)).toEqual({ status: 'graded', earned: 1800 });
    });
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('cancels with Escape and sends nothing', async () => {
    const user = userEvent.setup();
    render(<Gradebook courseId="c1" />);
    (await cell(/Student 001.*hw 1/)).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('textbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('keeps the editor open and explains an invalid entry', async () => {
    const user = userEvent.setup();
    render(<Gradebook courseId="c1" />);
    (await cell(/Student 001.*hw 1/)).focus();
    await user.keyboard('{Enter}');
    const input = await screen.findByRole('textbox');
    await user.clear(input);
    await user.type(input, 'abc{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Enter points/);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('shows a load failure', async () => {
    fetchMock.mockImplementation(() => json({ error: 'course not found' }, false));
    render(<Gradebook courseId="nope" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('course not found');
  });
});

describe('cell helpers', () => {
  it('formats cells and parses typed values', () => {
    expect(cellText({ status: 'graded', earned: 1850 })).toBe('18.50');
    expect(cellText({ status: 'excused' })).toBe('EX');
    expect(cellText(undefined)).toBe('—');
    expect(entryFromInput('', undefined)).toEqual({ status: 'missing' });
    expect(entryFromInput('ex', undefined)).toEqual({ status: 'excused' });
    expect(
      entryFromInput('18', {
        status: 'graded',
        earned: 1,
        submittedAt: '2027-02-12T10:00:00.000Z',
      }),
    ).toEqual({
      status: 'graded',
      earned: 1800,
      submittedAt: '2027-02-12T10:00:00.000Z',
    });
    expect(entryFromInput('x', undefined)).toBeNull();
  });
});

describe('StudentExplain and WhatIfForm', () => {
  it('renders the greedy comparison for a category', async () => {
    fetchMock.mockImplementation(() =>
      json({
        studentId: 's1',
        label: 'Student 001, Section A',
        current: {
          percent: '70.00',
          letter: 'C',
          categories: [
            {
              id: 'hw',
              name: 'Homework',
              weight: 100,
              configuredDrop: 1,
              effectiveDrop: 1,
              percent: '70.00',
              items: [
                {
                  id: 'a',
                  name: 'A',
                  earned: '2.00',
                  possible: '10.00',
                  daysLate: 0,
                  penaltyPercent: 0,
                  assumedZero: false,
                  dropped: false,
                },
                {
                  id: 'b',
                  name: 'B',
                  earned: '30.00',
                  possible: '100.00',
                  daysLate: 2,
                  penaltyPercent: 20,
                  assumedZero: false,
                  dropped: true,
                },
              ],
              excused: [],
              greedy: { percent: '46.67', dropped: ['a'] },
              gap: '23.33',
            },
          ],
        },
        projected: { percent: '70.00', letter: 'C', categories: [] },
      }),
    );
    render(<StudentExplain courseId="c1" studentId="s1" />);
    expect(await screen.findByText(/23.33 points below the best drop/)).toBeInTheDocument();
    expect(screen.getByText(/2 days late, -20%/)).toBeInTheDocument();
  });

  it('asks the server and prints the points needed', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() =>
      json({ status: 'points', assignment: 'hw-2', target: 'A', points: 76 }),
    );
    render(
      <WhatIfForm
        courseId="c1"
        studentId="s1"
        course={course}
        entries={{ 'hw-1': { status: 'graded', earned: 900 } }}
      />,
    );
    await user.selectOptions(screen.getByLabelText('Target letter'), 'A');
    await user.click(screen.getByRole('button', { name: /how many points/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'at least 76 points on hw-2 to reach A',
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/courses/c1/students/s1/what-if?assignment=hw-2&target=A',
    );
  });

  it('follows the open list when the chosen assignment gets graded', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() =>
      json({ status: 'points', assignment: 'hw-1', target: 'A', points: 5 }),
    );
    const props = { courseId: 'c1', studentId: 's1', course };
    const { rerender } = render(<WhatIfForm {...props} entries={{}} />);
    await user.selectOptions(screen.getByLabelText('Assignment'), 'hw-2');
    rerender(<WhatIfForm {...props} entries={{ 'hw-2': { status: 'graded', earned: 900 } }} />);
    expect(screen.getByLabelText('Assignment')).toHaveValue('hw-1');
    await user.click(screen.getByRole('button', { name: /how many points/i }));
    await screen.findByRole('status');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('assignment=hw-1');
  });
});
