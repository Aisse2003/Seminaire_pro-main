import { AccountStatus, GlobalRole, SubscriptionTier } from "@prisma/client";
import { prisma } from "../config/db";
import { badRequest, notFound } from "../utils/errors";
import { NotificationService } from "./notification.service";
import { HELD_BY_PLATFORM } from "./payment.service";

export class AdminService {
  /**
   * Lists partner hotels awaiting administrative validation.
   */
  static async getPendingHotels() {
    return await prisma.establishment.findMany({
      where: { status: "PENDING_VALIDATION" },
      include: {
        users: {
          include: {
            user: { select: { email: true, firstName: true, lastName: true, phone: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Validates or suspends a partner hotel account.
   */
  static async validateHotel(establishmentId: string, approve: boolean, adminUserId: string) {
    const status = approve ? "ACTIVE" : "SUSPENDED";

    const establishment = await prisma.$transaction(async (tx) => {
      const updated = await tx.establishment.update({
        where: { id: establishmentId },
        data: { status },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          action: "VALIDATE_HOTEL",
          entity: "Establishment",
          entityId: establishmentId,
          payloadAfter: JSON.stringify({ status }),
        },
      });

      return updated;
    });

    await NotificationService.notifyHotels(
      [establishmentId],
      approve ? "Votre établissement est publié" : "Votre établissement n'a pas été validé",
      approve ? "Les organisations peuvent maintenant vous envoyer des demandes de devis." : "Contactez l'équipe SeminairePro pour en connaître la raison."
    );
    return establishment;
  }

  /**
   * Platform-wide global analytics dashboard for Super Admins.
   */
  static async getDashboard() {
    const [
      totalOrgs,
      totalHotels,
      activeReservations,
      totalRevenue,
      totalCommissions,
    ] = await Promise.all([
      prisma.organization.count({ where: { status: "ACTIVE" } }),
      prisma.establishment.count({ where: { status: "ACTIVE" } }),
      prisma.reservation.count({ where: { status: { in: ["CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID"] } } }),
      prisma.payment.aggregate({
        where: { status: "SUCCESS" },
        _sum: { amountCfa: true },
      }),
      prisma.commission.aggregate({
        _sum: { amountCfa: true },
      }),
    ]);

    return {
      totalOrganizations: totalOrgs,
      totalActiveHotels: totalHotels,
      activeReservations,
      totalTransactionVolumeCfa: totalRevenue._sum.amountCfa || 0,
      totalPlatformCommissionsCfa: totalCommissions._sum.amountCfa || 0,
    };
  }

  /**
   * Platform commission tracking report.
   */
  static async getCommissions() {
    return await prisma.commission.findMany({
      include: {
        establishment: { select: { name: true, city: true } },
        // Paid online: the platform holds the money and keeps its commission
        reservation: { select: { bookingNumber: true, totalPriceCfa: true, _count: { select: { payments: { where: HELD_BY_PLATFORM } } } } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Queries security audit trail.
   */
  static async getAuditLogs(limit: number = 50) {
    return await prisma.auditLog.findMany({
      take: limit,
      include: {
        user: { select: { email: true, firstName: true, lastName: true, globalRole: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** Every organization and hotel, with their activity. */
  static async getAccounts() {
    const [organizations, establishments] = await Promise.all([
      prisma.organization.findMany({
        select: { id: true, legalName: true, city: true, status: true, createdAt: true, _count: { select: { users: true, eventRequests: true, reservations: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.establishment.findMany({
        select: { id: true, name: true, type: true, city: true, status: true, subscriptionTier: true, createdAt: true, _count: { select: { users: true, quotes: true, reservations: true } } },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return { organizations, establishments };
  }

  private static async log(userId: string, action: string, entity: string, entityId: string, payload: object) {
    await prisma.auditLog.create({ data: { userId, action, entity, entityId, payloadAfter: JSON.stringify(payload) } });
  }

  static async setOrganizationStatus(id: string, status: AccountStatus, adminId: string) {
    const org = await prisma.organization.update({ where: { id }, data: { status }, select: { id: true, status: true } });
    await this.log(adminId, "CHANGE_ACCOUNT_STATUS", "Organization", id, { status });
    return org;
  }

  static async setHotelStatus(id: string, status: AccountStatus, adminId: string) {
    const hotel = await prisma.establishment.update({ where: { id }, data: { status }, select: { id: true, status: true } });
    await this.log(adminId, "CHANGE_ACCOUNT_STATUS", "Establishment", id, { status });
    return hotel;
  }

  /** The tier decides the commission rate of future reservations. */
  static async setSubscription(id: string, tier: SubscriptionTier, adminId: string) {
    const hotel = await prisma.establishment.update({ where: { id }, data: { subscriptionTier: tier }, select: { id: true, subscriptionTier: true } });
    await this.log(adminId, "CHANGE_SUBSCRIPTION", "Establishment", id, { tier });
    return hotel;
  }

  static async getReservations() {
    return await prisma.reservation.findMany({
      select: {
        id: true, bookingNumber: true, startDate: true, endDate: true, status: true, totalPriceCfa: true, createdAt: true,
        organization: { select: { legalName: true } },
        establishment: { select: { name: true, city: true } },
        payments: { where: { status: "SUCCESS" }, select: { amountCfa: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
  }

  static async getTeam() {
    return await prisma.user.findMany({
      where: { globalRole: { not: "USER" } },
      select: { id: true, email: true, firstName: true, lastName: true, globalRole: true, lastLoginAt: true },
      orderBy: { createdAt: "asc" },
    });
  }

  /** Gives or removes a platform role. The person must already have an account. */
  static async setTeamRole(email: string, globalRole: GlobalRole, adminId: string) {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw notFound("Aucun compte n'utilise cette adresse.");
    if (user.id === adminId) throw badRequest("Vous ne pouvez pas modifier votre propre rôle.");
    await prisma.user.update({ where: { id: user.id }, data: { globalRole } });
    await this.log(adminId, "CHANGE_PLATFORM_ROLE", "User", user.id, { globalRole });
    return { id: user.id, globalRole };
  }
}
