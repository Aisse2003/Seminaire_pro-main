import nodemailer from "nodemailer";
import { env, isProduction } from "../config/env";

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    })
  : null;

export class MailService {
  static get enabled() {
    return transport !== null;
  }

  /** Never throws: an email problem must not cancel the user's action. */
  static async send(to: string, subject: string, text: string) {
    if (!transport) {
      // Local development without SMTP: the message is shown in the terminal
      if (!isProduction && process.env.NODE_ENV !== "test") console.log(`📧 [EMAIL NON ENVOYÉ] ${to} | ${subject}\n${text}`);
      return;
    }
    try {
      await transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
    } catch (err) {
      console.error("⚠️ Email sending failed:", err);
    }
  }
}
