import { start } from './server';
import { logger } from './utils/logger';

const app = await start().catch((error: Error) => {
  logger.fatal({ reason: error.message.replace(/\/\/[^@/]*@/g, '//***@') }, error.name === 'MongooseServerSelectionError'
    ? 'The database refused the connection. In MongoDB Atlas, open Network Access and allow this computer\'s current address'
    : 'The server could not start');
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    logger.info('shutting down');
    app.stop().then(() => process.exit(0), () => process.exit(1));
  });
}
