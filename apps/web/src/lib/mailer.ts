import nodemailer from 'nodemailer';
import type { Mailer } from '@surge/ports';
import { env } from './env.ts';
import { site } from './site.ts';

/** MAIL_FROM, else the shop's name and support address from site.config.json. */
function fallbackFrom() {
  const address = site().contact.supportEmail;
  if (!address) throw new Error('SMTP: set MAIL_FROM or contact.supportEmail in site.config.json');
  return { name: site().displayName, address };
}

/*
 * Email over plain SMTP, so the provider can be swapped by changing variables only:
 *   local   Mailpit (SMTP_HOST=mail or 127.0.0.1, port 1025, no password; nothing leaves the PC)
 *   live    Resend's SMTP (SMTP_HOST=smtp.resend.com, port 465, SMTP_USER=resend, SMTP_PASS=<Resend API key>)
 * With no SMTP_HOST, null is returned and the ports keep their in-memory outbox (mock and tests only; live refuses).
 */
export function smtpMailer(): Mailer | null {
  const s = env.smtp;
  if (!s.host) return null;
  const local = /^(127\.0\.0\.1|localhost|mail|mailpit)$/.test(s.host);
  // Away from this PC the password must never travel unencrypted: TLS from the start (465) or STARTTLS required.
  if (!local && !s.secure && s.port !== 587) throw new Error('SMTP: use port 465 (TLS) or 587 (STARTTLS) for a remote mail server');
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    requireTLS: !local && !s.secure,
    ...(s.user ? { auth: { user: s.user, pass: s.pass } } : {}),
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(msg) {
      await transport.sendMail({ from: s.from || fallbackFrom(), to: msg.to, subject: msg.subject, text: msg.text });
    },
  };
}
