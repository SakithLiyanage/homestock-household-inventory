import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const transport = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;
/** Captured in tests and local development, where no real email is sent. */
export const outbox: { to: string; subject: string; text: string }[] = [];

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (transport) {
    try {
      await transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
    } catch (error) {
      // Never surface this to the caller: it would reveal that the account exists.
      logger.error({ error }, 'could not send email');
    }
    return;
  }
  if (env.NODE_ENV === 'production') {
    logger.error('SMTP_URL is not set: password-reset email was not sent');
    return;
  }
  outbox.push({ to, subject, text });
  logger.warn(`[dev mail] ${subject}\n${text}`);
}
