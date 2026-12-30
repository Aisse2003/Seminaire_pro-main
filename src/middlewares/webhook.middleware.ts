import { createHmac, timingSafeEqual } from "crypto";
import { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware";
import { unauthorized } from "../utils/errors";

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

/**
 * Accepts a payment notification only if it is signed with the shared secret:
 * header "X-Webhook-Signature" = HMAC-SHA256 of the raw body, in hexadecimal.
 */
export function verifyWebhookSignature(secret: string) {
  return (req: RawBodyRequest, res: Response, next: NextFunction) => {
    if (!secret) return next(new AppError("Notifications de paiement non configurées.", 503, "WEBHOOK_DISABLED"));

    const expected = createHmac("sha256", secret).update(req.rawBody ?? Buffer.alloc(0)).digest();
    const received = Buffer.from(String(req.headers["x-webhook-signature"] ?? ""), "hex");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      return next(unauthorized("Signature invalide.", "INVALID_SIGNATURE"));
    }
    next();
  };
}
