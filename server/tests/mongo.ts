import path from 'node:path';

// One download, shared with `npm run server:local`.
process.env['MONGOMS_DOWNLOAD_DIR'] ??= path.resolve('node_modules/.cache/mongodb-memory-server');

/** Tests never touch the database in .env: they always get their own throwaway MongoDB. */
export default async function setup() {
  const { MongoMemoryReplSet } = await import('mongodb-memory-server');
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env['MONGODB_URI'] = mongo.getUri('homestock-test');
  return () => mongo.stop();
}
