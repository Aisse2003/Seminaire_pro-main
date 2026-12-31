import { Router } from "express";
import { EventRequestController } from "../controllers/eventRequest.controller";
import { authenticate } from "../middlewares/auth.middleware";
import { authorizeRoles } from "../middlewares/rbac.middleware";
import { validate } from "../middlewares/validate.middleware";
import { MESSAGE_ROLES, REQUEST_ROLES } from "../services/eventRequest.service";
import { CreateEventRequestSchema, DeclineRequestSchema, SendMessageSchema } from "../dtos";

const router = Router();

router.use(authenticate);

router.post(
  "/",
  authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER"]),
  validate(CreateEventRequestSchema),
  EventRequestController.create
);

router.get(
  "/",
  authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "ORG_FINANCE", "ORG_APPROVER", "ORG_VIEWER"]),
  EventRequestController.list
);

// Requests addressed to the connected hotel. Must stay above "/:id"
router.get(
  "/received",
  authorizeRoles(["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION"]),
  EventRequestController.listReceived
);

router.get(
  "/:id",
  authorizeRoles(REQUEST_ROLES),
  EventRequestController.getById
);

router.put("/:id", authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER"]), validate(CreateEventRequestSchema), EventRequestController.updateDraft);
router.delete("/:id", authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER"]), EventRequestController.removeDraft);
router.post("/:id/decline", authorizeRoles(["HOTEL_ADMIN", "HOTEL_COMMERCIAL"]), validate(DeclineRequestSchema), EventRequestController.decline);

router.post(
  "/:id/remind",
  authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER"]),
  EventRequestController.sendReminder
);

router.get(
  "/:id/messages",
  authorizeRoles(MESSAGE_ROLES),
  EventRequestController.getMessages
);

router.post(
  "/:id/messages",
  authorizeRoles(MESSAGE_ROLES),
  validate(SendMessageSchema),
  EventRequestController.sendMessage
);

router.post(
  "/:id/compare",
  authorizeRoles(["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "ORG_FINANCE", "ORG_APPROVER"]),
  EventRequestController.generateComparisonMatrix
);

export default router;
