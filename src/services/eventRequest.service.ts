import { prisma } from "../config/db";
import { CreateEventRequestInput, SendMessageInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { requireOrg } from "../utils/access";
import { badRequest, conflict, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { NotificationService } from "./notification.service";

const NOT_FOUND = "Demande d'événement non trouvée.";

/** Who may read a request, and who may read its messages. Same rule for their attachments. */
export const REQUEST_ROLES = ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "ORG_FINANCE", "ORG_APPROVER", "HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION"];
export const MESSAGE_ROLES = ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "HOTEL_ADMIN", "HOTEL_COMMERCIAL"];
const hasRole = (user: TokenPayload, roles: string[]) => [user.orgRole, user.hotelRole].some((r) => !!r && roles.includes(r));

/** A private document can only be attached by the organization or hotel that sent it. */
function assertOwnDocument(url: string | undefined, user: TokenPayload) {
  const owner = url?.match(/^\/uploads\/documents\/([^/]+)\//)?.[1];
  if (owner && owner !== user.orgId && owner !== user.hotelId) throw badRequest("Cette pièce jointe ne vous appartient pas.");
}

export class EventRequestService {
  /**
   * Tenant isolation: only the requesting organization and the targeted hotels can reach a request.
   */
  private static async findAllowed(id: string, user: TokenPayload) {
    const rfq = await prisma.eventRequest.findUnique({ where: { id }, include: { targets: true } });
    const asOrg = !!rfq && !!user.orgId && rfq.organizationId === user.orgId;
    const asHotel = !!rfq && rfq.status !== "DRAFT" && !!user.hotelId && rfq.targets.some((t) => t.establishmentId === user.hotelId);
    if (!rfq || (!asOrg && !asHotel)) throw notFound(NOT_FOUND);
    return { rfq, asOrg };
  }

  /** Refuses the document unless it is attached to a request or a message this person can read. */
  static async assertAttachmentReadable(attachmentUrl: string, user: TokenPayload) {
    const hotel = { targets: { some: { establishmentId: user.hotelId } }, status: { not: "DRAFT" as const } };
    const mine = [...(user.orgId ? [{ organizationId: user.orgId }] : []), ...(user.hotelId ? [hotel] : [])];
    const ownThread = user.hotelId ? [{ eventRequest: hotel, OR: [{ establishmentId: null }, { establishmentId: user.hotelId }] }] : [];
    const thread = [...(user.orgId ? [{ eventRequest: { organizationId: user.orgId } }] : []), ...ownThread];
    // Without organization nor hotel both lists are empty, and an empty OR matches nothing
    const found =
      (hasRole(user, REQUEST_ROLES) && (await prisma.eventRequest.findFirst({ where: { attachmentUrl, OR: mine }, select: { id: true } }))) ||
      (hasRole(user, MESSAGE_ROLES) && (await prisma.message.findFirst({ where: { attachmentUrl, OR: thread }, select: { id: true } })));
    if (!found) throw notFound("Document non trouvé.");
  }

  private static async findOwn(id: string, user: TokenPayload) {
    const organizationId = requireOrg(user);
    const rfq = await prisma.eventRequest.findFirst({
      where: { id, organizationId },
      include: {
        targets: true,
        quotes: { include: { establishment: { select: { id: true, name: true, city: true, standingStars: true } } } },
      },
    });
    if (!rfq) throw notFound(NOT_FOUND);
    return rfq;
  }

  /**
   * Creates a request, or updates a draft when an id is given. Unless it stays a draft, it is sent to the hotels.
   */
  static async save(input: CreateEventRequestInput, user: TokenPayload, draftId?: string) {
    const organizationId = requireOrg(user);
    assertOwnDocument(input.attachmentUrl, user);
    const targetIds = [...new Set(input.targetEstablishmentIds)];
    const published = await prisma.establishment.count({ where: { id: { in: targetIds }, status: "ACTIVE" } });
    if (published !== targetIds.length) {
      throw badRequest("Un des établissements choisis n'est plus disponible sur la plateforme.");
    }

    const data = {
      title: input.title,
      eventType: input.eventType,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      participantCount: input.participantCount,
      bedroomCount: input.bedroomCount || 0,
      budgetLimitCfa: input.budgetLimitCfa ?? null,
      preferredCity: input.preferredCity,
      responseDeadline: new Date(input.responseDeadline),
      specialRequests: input.specialRequests ?? null,
      attachmentUrl: input.attachmentUrl ?? null,
      status: input.draft ? ("DRAFT" as const) : ("SENT" as const),
      sentAt: input.draft ? null : new Date(),
    };
    const targets = { createMany: { data: targetIds.map((establishmentId) => ({ establishmentId })) } };
    const include = { targets: true, organization: { select: { legalName: true } } };

    const eventRequest = await prisma.$transaction(async (tx) => {
      if (draftId) {
        // Only a draft of the same organization can still be changed
        const { count } = await tx.eventRequest.updateMany({ where: { id: draftId, organizationId, status: "DRAFT" }, data });
        if (!count) throw notFound("Brouillon non trouvé.");
        await tx.eventRequestTarget.deleteMany({ where: { eventRequestId: draftId } });
      }
      const saved = draftId
        ? await tx.eventRequest.update({ where: { id: draftId }, data: { targets }, include })
        : await tx.eventRequest.create({ data: { ...data, organizationId, referenceNumber: newReference("RFQ"), targets }, include });

      // Audit Log
      if (!input.draft) {
        await tx.auditLog.create({
          data: {
            userId: user.userId,
            action: "CREATE_RFQ",
            entity: "EventRequest",
            entityId: saved.id,
            payloadAfter: JSON.stringify({ referenceNumber: saved.referenceNumber, targetCount: targetIds.length }),
          },
        });
      }
      return saved;
    });

    if (!input.draft) {
      await NotificationService.notifyHotels(
        targetIds,
        "Nouvelle demande de devis",
        `${eventRequest.organization.legalName} : ${eventRequest.title}, ${eventRequest.participantCount} participants (${eventRequest.referenceNumber}).`,
        ["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION"]
      );
    }
    return eventRequest;
  }

  static async removeDraft(id: string, user: TokenPayload) {
    const { count } = await prisma.eventRequest.deleteMany({ where: { id, organizationId: requireOrg(user), status: "DRAFT" } });
    if (!count) throw notFound("Brouillon non trouvé.");
    return { id };
  }

  /** The hotel cannot answer favourably: the organization is told at once. */
  static async decline(id: string, user: TokenPayload, reason?: string) {
    const { rfq, asOrg } = await this.findAllowed(id, user);
    if (asOrg) throw notFound(NOT_FOUND);
    const quoted = await prisma.quote.count({ where: { eventRequestId: id, establishmentId: user.hotelId } });
    if (quoted) throw conflict("Vous avez déjà envoyé un devis pour cette demande.");

    await prisma.eventRequestTarget.updateMany({
      where: { eventRequestId: id, establishmentId: user.hotelId },
      data: { declinedAt: new Date(), declineReason: reason ?? null },
    });
    const hotel = await prisma.establishment.findUnique({ where: { id: user.hotelId }, select: { name: true } });
    await NotificationService.notifyOrganization(
      rfq.organizationId,
      "Demande déclinée",
      `${hotel?.name} ne peut pas répondre à « ${rfq.title} ».${reason ? ` Motif : ${reason}` : ""}`,
      ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS"]
    );
    return { id };
  }

  /**
   * Lists RFQs belonging to an organization.
   */
  static async listByOrganization(organizationId: string, status?: string) {
    const whereClause: any = { organizationId };
    if (status) {
      whereClause.status = status;
    }

    return await prisma.eventRequest.findMany({
      where: whereClause,
      include: {
        targets: true,
        quotes: {
          select: { id: true, quoteNumber: true, totalAmountCfa: true, status: true, establishmentId: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Lists RFQs addressed to a hotel, with only that hotel's own quotes.
   */
  static async listByEstablishment(establishmentId: string) {
    return await prisma.eventRequest.findMany({
      where: { targets: { some: { establishmentId } }, status: { not: "DRAFT" } },
      include: {
        targets: { where: { establishmentId } },
        organization: { select: { id: true, legalName: true, logoUrl: true } },
        quotes: { where: { establishmentId } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Gets RFQ details. A hotel only sees its own quotes, never those of its competitors nor who they are.
   */
  static async getById(id: string, user: TokenPayload) {
    const { rfq, asOrg } = await this.findAllowed(id, user);
    const visible = asOrg ? {} : { establishmentId: user.hotelId };

    const [organization, quotes, hotels] = await Promise.all([
      prisma.organization.findUnique({ where: { id: rfq.organizationId }, select: { id: true, legalName: true, logoUrl: true } }),
      prisma.quote.findMany({
        where: { eventRequestId: id, ...visible },
        include: { establishment: { select: { id: true, name: true, city: true, standingStars: true } } },
      }),
      prisma.establishment.findMany({
        where: { id: { in: rfq.targets.map((t) => t.establishmentId) } },
        select: { id: true, name: true, city: true },
      }),
    ]);

    return {
      ...rfq,
      organization,
      quotes,
      targets: rfq.targets
        .filter((t) => asOrg || t.establishmentId === user.hotelId)
        .map((t) => ({ ...t, establishment: hotels.find((h) => h.id === t.establishmentId) ?? null })),
    };
  }

  /**
   * Reminds the targeted hotels that have not answered yet.
   */
  static async sendReminder(id: string, user: TokenPayload) {
    const rfq = await this.findOwn(id, user);
    if (rfq.status === "DRAFT") throw conflict("Ce brouillon n'a pas encore été envoyé aux établissements.");
    if (!["SENT", "IN_PROGRESS"].includes(rfq.status) || rfq.quotes.some((q) => q.status === "ACCEPTED")) {
      throw conflict("Cette demande n'attend plus de réponse.");
    }
    const respondedHotelIds = rfq.quotes.map((q) => q.establishmentId);
    const pendingHotelIds = rfq.targets.filter((t) => !t.declinedAt).map((t) => t.establishmentId).filter((hotelId) => !respondedHotelIds.includes(hotelId));

    await prisma.auditLog.create({
      data: {
        userId: user.userId,
        action: "SEND_RFQ_REMINDER",
        entity: "EventRequest",
        entityId: id,
        payloadAfter: JSON.stringify({ pendingHotelIds }),
      },
    });
    await NotificationService.notifyHotels(
      pendingHotelIds,
      "Rappel : une demande attend votre devis",
      `${rfq.title} (${rfq.referenceNumber}).`,
      ["HOTEL_ADMIN", "HOTEL_COMMERCIAL"]
    );

    return {
      message: `Relances envoyées avec succès à ${pendingHotelIds.length} établissement(s).`,
      pendingHotelIds,
    };
  }

  /**
   * Messages of a request. A hotel sees its own conversation and what is addressed to every hotel.
   */
  static async getMessages(eventRequestId: string, user: TokenPayload) {
    const { asOrg } = await this.findAllowed(eventRequestId, user);
    return await prisma.message.findMany({
      where: {
        eventRequestId,
        ...(!asOrg && { OR: [{ establishmentId: null }, { establishmentId: user.hotelId }] }),
      },
      include: {
        sender: { select: { id: true, firstName: true, lastName: true } },
        establishment: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  static async sendMessage(eventRequestId: string, user: TokenPayload, input: SendMessageInput) {
    const { rfq, asOrg } = await this.findAllowed(eventRequestId, user);
    assertOwnDocument(input.attachmentUrl, user);
    const targetIds = rfq.targets.map((t) => t.establishmentId);
    const establishmentId = asOrg ? input.establishmentId : user.hotelId;
    if (establishmentId && !targetIds.includes(establishmentId)) {
      throw badRequest("Cet établissement ne participe pas à la demande.");
    }

    const message = await prisma.message.create({
      data: {
        eventRequestId,
        establishmentId,
        senderId: user.userId,
        content: input.content,
        attachmentUrl: input.attachmentUrl,
      },
      include: {
        sender: { select: { id: true, firstName: true, lastName: true } },
        establishment: { select: { id: true, name: true } },
      },
    });

    const title = `Nouveau message : ${rfq.title}`;
    const body = `${message.sender.firstName} ${message.sender.lastName} vous a écrit (${rfq.referenceNumber}).`;
    if (asOrg) {
      await NotificationService.notifyHotels(establishmentId ? [establishmentId] : targetIds, title, body, ["HOTEL_ADMIN", "HOTEL_COMMERCIAL"]);
    } else {
      await NotificationService.notifyOrganization(rfq.organizationId, title, body, ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS"]);
    }
    return message;
  }

  /**
   * Generates a comparative matrix of received quotes for an RFQ.
   */
  static async generateComparisonMatrix(eventRequestId: string, user: TokenPayload) {
    const rfq = await this.findOwn(eventRequestId, user);
    const hotels = await prisma.establishment.findMany({
      where: { id: { in: rfq.quotes.map((q) => q.establishmentId) } },
      select: {
        id: true,
        equipments: { where: { isIncluded: true }, select: { name: true } },
        reviews: { where: { isModerated: true }, select: { ratingGlobal: true } },
        cancellationPolicy: true,
      },
    });
    const sentAt = rfq.sentAt ?? rfq.createdAt;

    return {
      rfqReference: rfq.referenceNumber,
      rfqTitle: rfq.title,
      participantCount: rfq.participantCount,
      matrix: rfq.quotes.map((quote) => {
        const hotel = hotels.find((h) => h.id === quote.establishmentId);
        const ratings = hotel?.reviews.map((r) => r.ratingGlobal) ?? [];
        return {
        averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
        responseHours: Math.max(0, Math.round((quote.createdAt.getTime() - sentAt.getTime()) / 3600000)),
        includedEquipments: hotel?.equipments.map((e) => e.name) ?? [],
        cancellationPolicy: hotel?.cancellationPolicy ?? null,
        quoteId: quote.id,
        quoteNumber: quote.quoteNumber,
        hotelName: quote.establishment.name,
        city: quote.establishment.city,
        standingStars: quote.establishment.standingStars,
        roomAmountCfa: quote.roomAmountCfa,
        bedroomAmountCfa: quote.bedroomAmountCfa,
        cateringAmountCfa: quote.cateringAmountCfa,
        discountCfa: quote.discountCfa,
        totalAmountCfa: quote.totalAmountCfa,
        costPerParticipantCfa: Math.round(Number(quote.totalAmountCfa) / rfq.participantCount),
        validUntil: quote.validUntil,
        status: quote.status,
        };
      }),
    };
  }
}
