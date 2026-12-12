import { useState } from 'react';
import type { WireGrades } from '../server/wire.js';
import { Gradebook } from './Gradebook.js';
import { StudentExplain } from './StudentExplain.js';
import { WhatIfForm } from './WhatIfForm.js';

const courseId = new URLSearchParams(window.location.search).get('course') ?? 'demo-101';

export function App() {
  const [grades, setGrades] = useState<WireGrades | null>(null);
  const [selected, setSelected] = useState<string | undefined>();
  const [version, setVersion] = useState(0);
  const student = grades?.students.find((s) => s.studentId === selected);

  return (
    <main>
      <h1>grade-dropper</h1>
      <p className="hint">
        Arrow keys move between cells, Enter edits, Escape cancels. Struck-through scores are the
        ones dropped to maximise the category score.
      </p>
      <Gradebook
        courseId={courseId}
        selectedStudentId={selected}
        onSelectStudent={setSelected}
        onData={(g) => {
          setGrades(g);
          setVersion((v) => v + 1);
        }}
      />
      {grades && student ? (
        <aside>
          <StudentExplain courseId={courseId} studentId={student.studentId} version={version} />
          <WhatIfForm
            key={student.studentId}
            courseId={courseId}
            studentId={student.studentId}
            course={grades.course}
            entries={student.entries}
          />
        </aside>
      ) : null}
    </main>
  );
}
