import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateFixture } from '../fixture/generate.js';
import { createApp } from './app.js';
import { createMemoryRepos } from './repo/memory.js';
import { createMongoRepos } from './repo/mongo.js';
import type { Repos } from './repo/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT ?? 3000);

async function openRepos(): Promise<{ repos: Repos; close: () => Promise<void> }> {
  const url = process.env.MONGO_URL;
  if (url) {
    const mongo = await createMongoRepos(url);
    return { repos: mongo, close: () => mongo.close() };
  }
  const repos = createMemoryRepos();
  const fixture = generateFixture();
  await repos.courses.create(fixture.course);
  await repos.scores.upsertMany(fixture.students);
  console.log('MONGO_URL not set: using an in-memory store seeded with the demo course "demo-101"');
  return { repos, close: async () => undefined };
}

async function main(): Promise<void> {
  const { repos, close } = await openRepos();
  const clock = { now: () => new Date() };
  const staticDir = dev ? undefined : path.resolve(here, '../../client');
  const app = createApp({ repos, clock, ...(staticDir ? { staticDir } : {}) });
  if (dev) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true } });
    app.use(vite.middlewares);
  }
  const server = app.listen(port, () =>
    console.log(`grade-dropper listening on http://localhost:${port}`),
  );
  const shutdown = (): void => {
    server.close(() => {
      close().then(
        () => process.exit(0),
        (err: unknown) => {
          console.error(err);
          process.exit(1);
        },
      );
    });
    server.closeAllConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
