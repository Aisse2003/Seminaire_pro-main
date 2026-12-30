import { Router } from "express";
import { NotificationController } from "../controllers/notification.controller";
import { authenticate } from "../middlewares/auth.middleware";

const router = Router();

router.use(authenticate);

router.get("/", NotificationController.getNotifications);
router.post("/read", NotificationController.markAllRead);

export default router;
