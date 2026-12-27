import { z } from 'zod';

const optional = z.string().trim().transform((v) => v || undefined).optional();
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a MongoDB connection string'),
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(365).default(60),
  /** Number of reverse proxies in front of the server (Render, Railway, nginx = 1). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Comma-separated browser origins. Mobile apps do not need this. */
  CORS_ORIGINS: z.string().default(''),
  RATE_LIMIT: z.enum(['on', 'off']).default('on'),
  SMTP_URL: optional,
  MAIL_FROM: z.string().default('HomeStock <no-reply@homestock.local>'),
  /** cloudinary://key:secret@cloud. Without it photos go to UPLOAD_DIR if that is set, otherwise into the database. */
  CLOUDINARY_URL: optional,
  UPLOAD_DIR: optional,
  OFF_BASE_URL: z.url().default('https://world.openfoodfacts.org'),
  OFF_USER_AGENT: z.string().default('HomeStock/1.0'),
  EXPO_ACCESS_TOKEN: optional,
  /** Lets a scheduler call GET /internal/digest. Only for hosts where the server does not keep running, such as Vercel. */
  CRON_SECRET: z.string().trim().transform((v) => v || undefined).pipe(z.string().min(16, 'must be at least 16 characters').optional()).optional(),
});
export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment. See server/.env.example\n${problems}`);
  }
  return parsed.data;
}
export const env = loadEnv();
