import { prisma } from "../config/db";
import { CreateQuoteInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { requireHotel, requireOrg } from "../utils/access";
import { badRequest, conflict, forbidden, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { bedroomStock } from "./availability.service";
import { NotificationService } from "./notification.service";

export class QuoteService {
  /**
   * Submits an official commercial quote (devis) for an RFQ addressed to the hotel.
   */
  static async createQuote(input: CreateQuoteInput, user: TokenPayload) {
    const establishmentId = requireHotel(user);
    const roomAmount = Number(input.roomAmountCfa);
    const bedroomAmount = Number(input.bedroomAmountCfa);
    const cateringAmount = Number(input.cateringAmountCfa);
    const discount = Number(input.discountCfa || 0);
    const totalAmountCfa = roomAmount + bedroomAmount + cateringAmount - discount;

    if (totalAmountCfa <= 0) {
      throw badRequest("Le montant total du devis doit être supérieur à zéro.");
    }

    const hotel = await prisma.establishment.findUnique({ where: { id: establishmentId }, select: { status: true } });
    if (hotel?.status !== "ACTIVE") throw forbidden("Votre établissement n'est pas actif sur la plateforme. Contactez l'équipe SeminairePro.");

    const rfq = await prisma.eventRequest.findFirst({
      where: { id: input.eventRequestId, status: { not: "DRAFT" }, targets: { some: { establishmentId } } },
      include: { quotes: { select: { status: true } } },
    });
    if (!rfq) throw notFound("Demande d'événement non trouvée.");
    if (rfq.quotes.some((q) => q.status === "ACCEPTED")) {
      throw conflict("L'organisation a déjà retenu une offre pour cette demande.");
    }
    if (bedroomAmount > 0 && rfq.bedroomCount > 0) {
      const stock = await bedroomStock(prisma, establishmentId);
      if (rfq.bedroomCount > stock) {
        throw badRequest(`La demande porte sur ${rfq.bedroomCount} chambres et votre fiche en compte ${stock}. Mettez à jour vos chambres, ou proposez un devis sans chambres.`, "NOT_ENOUGH_BEDROOMS");
      }
    }

    const quote = await prisma.$transaction(async (tx) => {
      // A quote cancels an earlier refusal
      await tx.eventRequestTarget.updateMany({
        where: { eventRequestId: input.eventRequestId, establishmentId },
        data: { declinedAt: null, declineReason: null },
      });
      const created = await tx.quote.create({
        data: {
          quoteNumber: newReference("DEV"),
          eventRequestId: input.eventRequestId,
          establishmentId,
          roomAmountCfa: roomAmount,
          bedroomAmountCfa: bedroomAmount,
          cateringAmountCfa: cateringAmount,
          discountCfa: discount,
          totalAmountCfa,
          validUntil: new Date(input.validUntil),
          status: "PENDING",
          notes: input.notes,
        },
        include: {
          establishment: { select: { id: true, name: true, city: true } },
          eventRequest: { select: { id: true, referenceNumber: true, title: true } },
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "CREATE_QUOTE",
          entity: "Quote",
          entityId: created.id,
          payloadAfter: JSON.stringify({ quoteNumber: created.quoteNumber, totalAmountCfa, validUntil: input.validUntil }),
        },
      });

      return created;
    });

    await NotificationService.notifyOrganization(
      rfq.organizationId,
      "Devis reçu",
      `${quote.establishment.name} a répondu à « ${rfq.title} » (${quote.quoteNumber}).`,
      ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "ORG_APPROVER"]
    );
    return quote;
  }

  /**
   * Fetches all quotes received by an organization across its RFQs.
   */
  static async getReceivedQuotes(organizationId: string) {
    return await prisma.quote.findMany({
      where: {
        eventRequest: {
          organizationId,
        },
      },
      include: {
        establishment: { select: { id: true, name: true, city: true, standingStars: true } },
        eventRequest: { select: { id: true, referenceNumber: true, title: true, participantCount: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** A pending quote addressed to the caller's organization. */
  private static async findPending(quoteId: string, user: TokenPayload) {
    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, eventRequest: { organizationId: requireOrg(user) } },
      include: { eventRequest: true, establishment: { select: { status: true } } },
    });
    if (!quote) throw notFound("Devis non trouvé.");
    if (quote.status !== "PENDING") throw conflict("Une décision a déjà été prise sur ce devis.");
    return quote;
  }

  /**
   * Accepts a quote and moves RFQ status to IN_PROGRESS.
   */
  static async acceptQuote(quoteId: string, user: TokenPayload) {
    const quote = await this.findPending(quoteId, user);
    if (quote.validUntil < new Date()) throw conflict("Ce devis n'est plus valable.", "QUOTE_EXPIRED");
    if (quote.establishment.status !== "ACTIVE") throw conflict("Cet établissement n'est plus disponible sur la plateforme.", "HOTEL_UNAVAILABLE");

    const updatedQuote = await prisma.$transaction(async (tx) => {
      // One decision at a time for a given request
      await tx.$queryRaw`SELECT id FROM event_requests WHERE id = ${quote.eventRequestId} FOR UPDATE`;
      const { count } = await tx.quote.updateMany({ where: { id: quoteId, status: "PENDING" }, data: { status: "ACCEPTED" } });
      if (!count) throw conflict("Une décision a déjà été prise sur ce devis.");

      // Mark other pending quotes for the same RFQ as SUPERSEDED
      await tx.quote.updateMany({
        where: { eventRequestId: quote.eventRequestId, id: { not: quoteId }, status: "PENDING" },
        data: { status: "SUPERSEDED" },
      });
      await tx.eventRequest.update({ where: { id: quote.eventRequestId }, data: { status: "IN_PROGRESS" } });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "ACCEPT_QUOTE",
          entity: "Quote",
          entityId: quoteId,
          payloadAfter: JSON.stringify({ status: "ACCEPTED" }),
        },
      });

      return await tx.quote.findUnique({ where: { id: quoteId } });
    });

    await NotificationService.notifyHotels([quote.establishmentId], "Devis accepté", `Votre devis ${quote.quoteNumber} pour « ${quote.eventRequest.title} » a été retenu.`);
    return updatedQuote;
  }

  /**
   * Rejects a quote with optional notes.
   */
  static async rejectQuote(quoteId: string, user: TokenPayload, notes?: string) {
    const quote = await this.findPending(quoteId, user);

    const updatedQuote = await prisma.$transaction(async (tx) => {
      const updated = await tx.quote.update({
        where: { id: quoteId },
        data: {
          status: "REJECTED",
          notes: notes ? `${quote.notes || ""}\n[Motif de rejet]: ${notes}`.trim() : quote.notes,
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "REJECT_QUOTE",
          entity: "Quote",
          entityId: quoteId,
          payloadAfter: JSON.stringify({ status: "REJECTED", notes }),
        },
      });

      return updated;
    });

    await NotificationService.notifyHotels([quote.establishmentId], "Devis refusé", `Votre devis ${quote.quoteNumber} pour « ${quote.eventRequest.title} » n'a pas été retenu.${notes ? ` Motif : ${notes}` : ""}`);
    return updatedQuote;
  }
}
