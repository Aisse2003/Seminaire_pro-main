import { prisma } from "../config/db";
import { badRequest, notFound } from "../utils/errors";
import { inviteMember, memberUser } from "./invitation.service";
import { UpdateOrgProfileInput, AddOrgUserInput, UpdateApprovalWorkflowInput } from "../dtos";

export class OrganizationService {
  /**
   * Retrieves the profile and details of an organization.
   */
  static async getProfile(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        users: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!org) {
      throw notFound("Organisation non trouvée.");
    }

    return org;
  }

  /**
   * Updates an organization's profile and administrative information.
   */
  static async updateProfile(organizationId: string, input: UpdateOrgProfileInput) {
    return await prisma.organization.update({
      where: { id: organizationId },
      data: input,
    });
  }

  /**
   * Lists all staff users attached to an organization.
   */
  static async getUsers(organizationId: string) {
    return await prisma.organizationUser.findMany({
      where: { organizationId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
  }

  /**
   * Adds a staff user to the organization. A new user receives a link to choose a password.
   */
  static async addUser(organizationId: string, input: AddOrgUserInput) {
    const { legalName } = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { legalName: true } });
    return await inviteMember(input, legalName, (tx, userId) =>
      tx.organizationUser.create({ data: { organizationId, userId, role: input.role }, include: { user: memberUser } })
    );
  }

  /**
   * Revokes user access from an organization.
   */
  static async removeUser(organizationId: string, userId: string, currentUserId?: string) {
    if (userId === currentUserId) {
      throw badRequest("Vous ne pouvez pas retirer votre propre accès.");
    }
    return await prisma.organizationUser.delete({
      where: {
        organizationId_userId: {
          organizationId,
          userId,
        },
      },
    });
  }

  /**
   * Updates internal approval workflow activation setting.
   */
  static async updateApprovalWorkflow(organizationId: string, input: UpdateApprovalWorkflowInput) {
    return await prisma.organization.update({
      where: { id: organizationId },
      data: {
        approvalProcessActive: input.approvalProcessActive,
      },
    });
  }

  /**
   * Retrieves synthetic metrics for the Organization dashboard.
   */
  static async getDashboard(organizationId: string) {
    const [totalRequests, totalReservations, pendingApprovals, recentReservations] = await Promise.all([
      prisma.eventRequest.count({ where: { organizationId } }),
      prisma.reservation.count({ where: { organizationId } }),
      prisma.reservation.count({
        where: {
          organizationId,
          status: "PENDING_INTERNAL_APPROVAL",
        },
      }),
      prisma.reservation.findMany({
        where: { organizationId },
        take: 5,
        orderBy: { createdAt: "desc" },
        include: {
          establishment: { select: { name: true, city: true } },
          quote: { select: { quoteNumber: true, totalAmountCfa: true } },
        },
      }),
    ]);

    return {
      totalRequests,
      totalReservations,
      pendingApprovals,
      recentReservations,
    };
  }
}
