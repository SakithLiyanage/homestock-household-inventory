import { createServer } from 'node:http';
import { attachDatabasePool, waitUntil } from '@vercel/functions';
import mongoose from 'mongoose';
import { createApp } from './app';
import { connect } from './server';
import { shareEvents } from './sockets/hub';
import { attachSockets } from './sockets/index';
import { setKeepAlive } from './utils/background';

/*
 * Vercel starts as many copies of this as it needs and pauses them between
 * requests. Nothing may therefore live only in memory: live events and login
 * limits go through the database, and the daily digest is called by a cron job.
 */
setKeepAlive(waitUntil);
shareEvents();
await connect(undefined, { maxPoolSize: 10, maxIdleTimeMS: 60_000 });
attachDatabasePool(mongoose.connection.getClient() as never);

const http = createServer(createApp());
attachSockets(http);
export default http;
