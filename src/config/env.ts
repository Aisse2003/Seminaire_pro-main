import dotenv from "dotenv";

dotenv.config();

const isTest = process.env.NODE_ENV === "test";
export const isProduction = process.env.NODE_ENV === "production";

/** Reads a mandatory secret. The API refuses to start without it, or with the sample value in production. */
function secret(name: string): string {
  const value = process.env[name];
  if (!value) {
    if (isTest) return `test-${name}`;
    throw new Error(`La variable ${name} est obligatoire. Copiez .env.example en .env et renseignez-la.`);
  }
  if (isProduction && (value.length < 32 || /^(super_secret|dev_)/.test(value))) {
    throw new Error(`${name} doit être une valeur aléatoire d'au moins 32 caractères en production.`);
  }
  return value;
}

const address = (value?: string) => (value || "").replace(/\/$/, "");
const publicUrl = address(process.env.PUBLIC_URL);

export const env = {
  JWT_SECRET: secret("JWT_SECRET"),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "1d",
  /** Web app address, used in links sent by email */
  FRONTEND_URL: address(process.env.FRONTEND_URL) || "http://localhost:5173",
  /** Public address of this API, used for uploaded files. Guessed from the request if empty */
  PUBLIC_URL: publicUrl,
  UPLOAD_DIR: process.env.UPLOAD_DIR || "./uploads",
  /** Attachments of requests and messages. Must stay out of any folder served by the web server */
  DOCUMENT_DIR: process.env.DOCUMENT_DIR || "./documents-prives",
  /** Online payments (Wave, Orange Money, Free Money, card). Without keys: simulated in development, refused in production */
  DEXPAY: {
    apiUrl: address(process.env.DEXPAY_API_URL),
    publicKey: process.env.DEXPAY_PUBLIC_KEY || "",
    secretKey: process.env.DEXPAY_API_SECRET || "",
    returnUrl: address(process.env.DEXPAY_RETURN_URL || process.env.FRONTEND_URL),
    webhookUrl: process.env.DEXPAY_WEBHOOK_URL || (publicUrl && `${publicUrl}${process.env.API_PREFIX || "/api/v1"}/payments/webhook/dexpay`),
    clientPaysFees: process.env.DEXPAY_CLIENT_PAYS_FEES === "true",
  },
  /** Signs simulated payments, in development only. Without it, the simulation is off */
  PAYMENT_SIMULATION_SECRET: isProduction ? "" : process.env.PAYMENT_SIMULATION_SECRET || "",
  SMTP_HOST: process.env.SMTP_HOST || "",
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || "",
  SMTP_PASSWORD: process.env.SMTP_PASSWORD || "",
  MAIL_FROM: process.env.MAIL_FROM || "SeminairePro <no-reply@localhost>",
};
