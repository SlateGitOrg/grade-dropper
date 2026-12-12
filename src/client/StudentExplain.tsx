import { useEffect, useState } from 'react';
import type { WireExplain, WireExplainCategory } from '../server/wire.js';
import { fetchExplain } from './api.js';

export interface StudentExplainProps {
  courseId: string;
  studentId: string;
  /** Changes whenever scores are edited so the panel reloads. */
  version?: number;
}

function CategoryBlock({ category }: { category: WireExplainCategory }) {
  const differs = category.gap !== '0.00';
  return (
    <section aria-label={category.name}>
      <h4>
        {category.name} ({category.weight}%): {category.percent ?? 'no graded work'}
      </h4>
      <ul>
        {category.items.map((i) => (
          <li key={i.id} className={i.dropped ? 'dropped' : undefined}>
            {i.dropped ? <s>{i.name}</s> : i.name}: {i.earned} / {i.possible}
            {i.daysLate > 0 ? ` (${i.daysLate} days late, -${i.penaltyPercent}%)` : ''}
            {i.assumedZero ? ' (not graded, counted as 0)' : ''}
            {i.dropped ? ' - dropped' : ''}
          </li>
        ))}
        {category.excused.map((id) => (
          <li key={id}>{id}: excused</li>
        ))}
      </ul>
      <p>
        Dropping the lowest percentages instead would score {category.greedy.percent ?? 'n/a'}
        {differs ? `, ${category.gap} points below the best drop.` : ', the same as the best drop.'}
      </p>
    </section>
  );
}

export function StudentExplain({ courseId, studentId, version = 0 }: StudentExplainProps) {
  const [data, setData] = useState<WireExplain | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchExplain(courseId, studentId)
      .then((d) => {
        if (live) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
  }, [courseId, studentId, version]);

  if (error) return <p role="alert">Could not explain this grade: {error}</p>;
  if (!data) return <p>Loading explanation...</p>;
  return (
    <div className="explain">
      <h3>{data.label}</h3>
      <p>
        Current grade {data.current.percent ?? 'n/a'}% ({data.current.letter ?? 'n/a'}); projected{' '}
        {data.projected.percent ?? 'n/a'}% ({data.projected.letter ?? 'n/a'}).
      </p>
      {data.current.categories.map((c) => (
        <CategoryBlock key={c.id} category={c} />
      ))}
    </div>
  );
}
