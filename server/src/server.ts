import { createServer, type Server as HttpServer } from 'node:http';
import mongoose, { type ConnectOptions } from 'mongoose';
import { schedule } from 'node-cron';
import { createApp } from './app';
import { env } from './config/env';
import { initModels } from './models/index';
import { runDigests } from './services/notificationService';
import { stopWatching } from './sockets/hub';
import { attachSockets } from './sockets/index';
import { logger } from './utils/logger';

export async function connect(uri = env.MONGODB_URI, options: ConnectOptions = {}): Promise<void> {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000, autoIndex: false, autoCreate: false, ...options });
  await initModels();
}

/** A server that keeps running: this computer, a VPS, Render. For Vercel see vercel.ts. */
export async function start(uri = env.MONGODB_URI, port = env.PORT): Promise<{ http: HttpServer; stop: () => Promise<void> }> {
  await connect(uri);
  const http = createServer(createApp());
  const io = attachSockets(http);
  await new Promise<void>((resolve, reject) => { http.once('error', reject); http.listen(port, resolve); });
  const digest = () => runDigests().catch((error) => logger.error({ error }, 'expiry digest failed'));
  const job = schedule('5 * * * *', digest);
  void digest();
  logger.info(`HomeStock API listening on port ${port}`);
  return {
    http,
    async stop() {
      await job.stop();
      await io.close();
      await stopWatching();
      await mongoose.disconnect();
    },
  };
}
