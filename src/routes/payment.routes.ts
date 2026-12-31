import { Router } from "express";
import { PaymentController } from "../controllers/payment.controller";
import { authenticate } from "../middlewares/auth.middleware";
import { authorizeRoles } from "../middlewares/rbac.middleware";
import { validate } from "../middlewares/validate.middleware";
import { verifyWebhookSignature } from "../middlewares/webhook.middleware";
import { env } from "../config/env";
import { InitiatePaymentSchema, PaymentWebhookSchema, RecordRefundSchema } from "../dtos";

const router = Router();

// Webhook System Callbacks: no user token, but a mandatory signature
router.post("/webhook/dexpay", verifyWebhookSignature(env.DEXPAY.secretKey), PaymentController.dexpayWebhook);
// Development only: replaces the operator (npm run payer)
router.post("/webhook/simulation", verifyWebhookSignature(env.PAYMENT_SIMULATION_SECRET), validate(PaymentWebhookSchema), PaymentController.simulate);

// Protected Payment Endpoints
router.use(authenticate);

router.post(
  "/initiate",
  authorizeRoles(["ORG_ADMIN", "ORG_FINANCE"]),
  validate(InitiatePaymentSchema),
  PaymentController.initiate
);

router.post("/refunds", authorizeRoles(["HOTEL_ADMIN", "HOTEL_FINANCE"]), validate(RecordRefundSchema), PaymentController.refund);

router.get("/payouts", authorizeRoles(["HOTEL_ADMIN", "HOTEL_FINANCE"]), PaymentController.hotelPayouts);

router.get(
  "/status/:transactionRef",
  authorizeRoles(["ORG_ADMIN", "ORG_FINANCE", "HOTEL_ADMIN", "HOTEL_FINANCE"]),
  PaymentController.getStatus
);

export default router;
