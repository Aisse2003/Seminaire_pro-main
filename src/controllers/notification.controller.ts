import { NotificationService } from "../services/notification.service";
import { respond } from "../utils/respond";

export class NotificationController {
  static getNotifications = respond((req) => NotificationService.getUserNotifications(req.user!.userId));
  static markAllRead = respond((req) => NotificationService.markAllRead(req.user!.userId));
}
