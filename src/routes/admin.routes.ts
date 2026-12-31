import { Router } from "express";
import { AdminController } from "../controllers/admin.controller";
import { authenticate } from "../middlewares/auth.middleware";
import { authorizeRoles } from "../middlewares/rbac.middleware";
import { validate } from "../middlewares/validate.middleware";
import { PaymentController } from "../controllers/payment.controller";
import { AccountStatusSchema, RecordPayoutSchema, RefundSentSchema, SubscriptionSchema, TeamRoleSchema, ValidateHotelSchema } from "../dtos";

const router = Router();

router.use(authenticate);

router.get(
  "/pending-hotels",
  authorizeRoles(["SUPER_ADMIN", "PARTNER_MANAGER"]),
  AdminController.getPendingHotels
);

router.post(
  "/hotels/:id/validate",
  authorizeRoles(["SUPER_ADMIN", "PARTNER_MANAGER"]),
  validate(ValidateHotelSchema),
  AdminController.validateHotel
);

router.get(
  "/dashboard",
  authorizeRoles(["SUPER_ADMIN", "FINANCIAL_MANAGER"]),
  AdminController.getDashboard
);

router.get(
  "/commissions",
  authorizeRoles(["SUPER_ADMIN", "FINANCIAL_MANAGER"]),
  AdminController.getCommissions
);

const finance = authorizeRoles(["SUPER_ADMIN", "FINANCIAL_MANAGER"]);
router.get("/payouts", finance, PaymentController.payouts);
router.post("/payouts", finance, validate(RecordPayoutSchema), PaymentController.recordPayout);
router.post("/refunds/:id/sent", finance, validate(RefundSentSchema), PaymentController.refundSent);

router.get(
  "/audit-logs",
  authorizeRoles(["SUPER_ADMIN"]),
  AdminController.getAuditLogs
);

const accounts = authorizeRoles(["SUPER_ADMIN", "ADMIN_FUNCTIONAL", "PARTNER_MANAGER"]);
router.get("/accounts", accounts, AdminController.getAccounts);
router.put("/organizations/:id/status", accounts, validate(AccountStatusSchema), AdminController.setOrganizationStatus);
router.put("/hotels/:id/status", accounts, validate(AccountStatusSchema), AdminController.setHotelStatus);
router.put("/hotels/:id/subscription", authorizeRoles(["SUPER_ADMIN", "FINANCIAL_MANAGER"]), validate(SubscriptionSchema), AdminController.setSubscription);
router.get("/reservations", authorizeRoles(["SUPER_ADMIN", "ADMIN_FUNCTIONAL", "FINANCIAL_MANAGER", "SUPPORT_AGENT"]), AdminController.getReservations);
router.get("/team", authorizeRoles(["SUPER_ADMIN"]), AdminController.getTeam);
router.put("/team", authorizeRoles(["SUPER_ADMIN"]), validate(TeamRoleSchema), AdminController.setTeamRole);

export default router;
