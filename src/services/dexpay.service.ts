import { env, isProduction } from "../config/env";
import { AppError } from "../middlewares/error.middleware";

export type DexpayStatus = "initiated" | "pending" | "processing" | "completed" | "cancelled" | "failed" | "refund_pending" | "refunded" | "partially_refunded";

export interface DexpaySession {
  id?: string;
  reference: string;
  amount: number;
  currency: string;
  status: DexpayStatus;
  payment_url: string;
  isSandbox: boolean;
}

/** DEXPAY refuses anything below this amount. */
export const DEXPAY_MINIMUM_CFA = 100;

const { apiUrl, publicKey, secretKey, returnUrl, webhookUrl, clientPaysFees } = env.DEXPAY;
const live = secretKey.startsWith("sk_live_");
const unavailable = () => new AppError("Le service de paiement ne répond pas. Réessayez dans un instant.", 503, "PAYMENT_UNAVAILABLE");

/** Wrong settings stop the API at startup rather than at the first payment. */
if (publicKey || secretKey) {
  if (!publicKey || !secretKey) throw new Error("DEXPAY_PUBLIC_KEY et DEXPAY_API_SECRET vont ensemble.");
  if (publicKey.startsWith("pk_live_") !== live) throw new Error("Les deux clés DEXPAY doivent venir du même environnement (test ou réel).");
  if (live && !isProduction) throw new Error("Clés DEXPAY réelles refusées hors production : utilisez les clés de test.");
  for (const [name, url] of [["DEXPAY_API_URL", apiUrl], ["DEXPAY_RETURN_URL (ou FRONTEND_URL)", returnUrl], ["DEXPAY_WEBHOOK_URL (ou PUBLIC_URL)", webhookUrl]]) {
    if (!/^https:\/\/[^/]+\.[^/]+/.test(url)) throw new Error(`${name} doit être une adresse publique en https : DEXPAY refuse les autres.`);
  }
}

/** DEXPAY API. The keys never leave this file: no log, no error message. */
export class DexpayService {
  static readonly enabled = Boolean(publicKey && secretKey);
  /** True once DEXPAY accepts our keys from this server, false when it rejects them (key, or IP address not allowed). */
  static ready: boolean | null = null;

  /** Reads a reference that does not exist: no payment is created. */
  static async checkAccess() {
    if (this.enabled && !this.ready) await this.call("GET", "/checkout-sessions/controle-acces").catch(() => {});
  }

  static createSession(p: { reference: string; label: string; amountCfa: number; reservationId: string; expiresAt: Date }): Promise<DexpaySession> {
    const back = `${returnUrl}/organisation/reservations/${p.reservationId}?paiement=${encodeURIComponent(p.reference)}`;
    return this.call<{ data: DexpaySession }>("POST", "/checkout-sessions", {
      reference: p.reference,
      item_name: p.label.slice(0, 120),
      amount: p.amountCfa,
      currency: "XOF",
      success_url: back,
      failure_url: back,
      webhook_url: webhookUrl,
      is_one_shot_payment: true,
      client_support_fee: clientPaysFees,
      expires_at: p.expiresAt.toISOString(),
    }).then((r) => r!.data);
  }

  /** The only status that counts: read from DEXPAY, never deduced from a notification or from the return page. */
  static getSession(reference: string): Promise<DexpaySession | null> {
    return this.call<DexpaySession>("GET", `/checkout-sessions/${encodeURIComponent(reference)}`);
  }

  /** Why a session cannot be credited to a payment, or null if it matches exactly. */
  static mismatch(session: DexpaySession, expected: { reference: string; amountCfa: number }): string | null {
    if (session.reference !== expected.reference) return "référence différente";
    if (Number(session.amount) !== expected.amountCfa || session.currency !== "XOF") return `montant différent (${session.amount} ${session.currency})`;
    if (Boolean(session.isSandbox) === live) return "environnement différent (test ou réel)";
    return null;
  }

  private static async call<T>(method: "GET" | "POST", path: string, body?: object): Promise<T | null> {
    const where = `${method} ${path.split("/")[1]}`;
    let status: number, text: string;
    try {
      const res = await fetch(apiUrl + path, {
        method,
        headers: { "x-api-key": publicKey, "x-api-secret": secretKey, "Content-Type": "application/json", Accept: "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      status = res.status;
      text = await res.text();
    } catch (err) {
      console.error(`⚠️ DEXPAY injoignable (${where}) : ${(err as Error).name}`);
      throw unavailable();
    }
    if (status === 401 || status === 403) this.ready = false;
    else if (status < 500) this.ready = true;
    if (method === "GET" && status === 404) return null;
    let data: any;
    try { data = JSON.parse(text); } catch { data = null; }
    if (status >= 400 || !data) {
      console.error(`⚠️ DEXPAY a refusé ${where} : HTTP ${status} ${String(data?.message ?? "").slice(0, 200)}`);
      throw unavailable();
    }
    return data as T;
  }
}
