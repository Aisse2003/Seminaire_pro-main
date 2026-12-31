import { HotelRole, OrgRole } from "@prisma/client";
import { prisma } from "../config/db";
import { MailService } from "./mail.service";

export class NotificationService {
  /**
   * Fetches user in-app notifications.
   */
  static async getUserNotifications(userId: string) {
    return await prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  static async markAllRead(userId: string) {
    const { count } = await prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
    return { updated: count };
  }

  /**
   * In-app notification for the staff of an organization, plus an email when SMTP is configured.
   * Never throws: called after the main action has succeeded.
   */
  static async notifyOrganization(organizationId: string, title: string, body: string, roles?: OrgRole[], exceptUserId?: string) {
    try {
      const members = await prisma.organizationUser.findMany({
        where: { organizationId, ...(roles && { role: { in: roles } }) },
        select: { user: { select: { id: true, email: true } } },
      });
      await this.deliver(members.map((m) => m.user), title, body, exceptUserId);
    } catch (err) {
      console.error("⚠️ Notification failed:", err);
    }
  }

  static async notifyHotels(establishmentIds: string[], title: string, body: string, roles?: HotelRole[], exceptUserId?: string) {
    try {
      const members = await prisma.establishmentUser.findMany({
        where: { establishmentId: { in: establishmentIds }, ...(roles && { role: { in: roles } }) },
        select: { user: { select: { id: true, email: true } } },
      });
      await this.deliver(members.map((m) => m.user), title, body, exceptUserId);
    } catch (err) {
      console.error("⚠️ Notification failed:", err);
    }
  }

  /** The people in charge of money at SeminairePro. */
  static async notifyPlatform(title: string, body: string) {
    try {
      await this.deliver(await prisma.user.findMany({ where: { globalRole: { in: ["SUPER_ADMIN", "FINANCIAL_MANAGER"] }, status: "ACTIVE" }, select: { id: true, email: true } }), title, body);
    } catch (err) {
      console.error("⚠️ Notification failed:", err);
    }
  }

  private static async deliver(users: { id: string; email: string }[], title: string, body: string, exceptUserId?: string) {
    const targets = users.filter((u) => u.id !== exceptUserId);
    if (!targets.length) return;
    await prisma.notification.createMany({
      data: targets.map((u) => ({ userId: u.id, title, body, channel: "IN_APP" })),
    });
    if (MailService.enabled) await Promise.all(targets.map((u) => MailService.send(u.email, title, body)));
  }
}
