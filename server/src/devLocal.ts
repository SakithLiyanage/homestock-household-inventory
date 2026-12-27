/** Runs the API with a MongoDB on this machine: no Atlas account or internet needed. Data is kept in server/.data. */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Share the MongoDB download with the tests.
process.env['MONGOMS_DOWNLOAD_DIR'] ??= path.resolve('node_modules/.cache/mongodb-memory-server');
const { MongoMemoryReplSet } = await import('mongodb-memory-server');

const dir = path.resolve('.data');
const dbPath = path.join(dir, 'db');
mkdirSync(dbPath, { recursive: true });
const secretFile = path.join(dir, 'secret');
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(48).toString('base64url'));

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ dbPath, port: 27027 }] });
process.env['MONGODB_URI'] = mongo.getUri('homestock');
process.env['JWT_ACCESS_SECRET'] ??= readFileSync(secretFile, 'utf8');
const { start } = await import('./server');
const app = await start();
process.once('SIGINT', () => app.stop().then(() => mongo.stop({ doCleanup: false })).then(() => process.exit(0)));
