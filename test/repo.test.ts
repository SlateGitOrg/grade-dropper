import { randomBytes } from 'node:crypto';
import { createMemoryRepos } from '../src/server/repo/memory.js';
import { repoContract } from './repo.contract.js';

repoContract('memory', async () => createMemoryRepos());

const url = process.env.MONGO_URL;
repoContract(
  'mongo (MONGO_URL)',
  async () => {
    const { createMongoReposForTest } = await import('../src/server/repo/mongo.js');
    const repos = await createMongoReposForTest(url ?? '', randomBytes(4).toString('hex'));
    return {
      ...repos,
      cleanup: async () => {
        await repos.drop();
        await repos.close();
      },
    };
  },
  !url,
);
