import { OrgRole } from "@prisma/client";
import { prisma } from "../config/db";
import { HoldOptionInput, SubmitApprovalInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { assertOwner, requireOrg } from "../utils/access";
import { badRequest, conflict, forbidden, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { assertBedroomsAvailable, lockEstablishment, lockReservation, occupying, overlapping } from "./availability.service";
import { NotificationService } from "./notification.service";
import { heldByPlatform, refundDue } from "./payment.service";

const NOT_FOUND = "Réservation non trouvée.";

/** Forms send dates without seconds. */
const toMinute = (d: Date) => Math.floor(d.getTime() / 60_000);

/** Who signs at each level. The account administrator can sign everywhere. */
const APPROVERS: Record<number, OrgRole[]> = {
  1: ["ORG_ADMIN", "ORG_LOGISTICS"],
  2: ["ORG_ADMIN", "ORG_FINANCE"],
  3: ["ORG_ADMIN", "ORG_APPROVER"],
};
const LEVEL_NAMES: Record<number, string> = { 1: "logistique", 2: "finances", 3: "direction" };

export class ReservationService {
  /**
   * Holds a temporary option on a quote and meeting room.
   * Strictly enforces Anti-Double Booking Rule #2: the hotel row is locked first, so two
   * simultaneous requests are checked one after the other.
   */
  static async holdOption(input: HoldOptionInput, user: TokenPayload) {
    const organizationId = requireOrg(user);
    const quote = await prisma.quote.findFirst({
      where: { id: input.quoteId, eventRequest: { organizationId } },
      include: { eventRequest: true, establishment: { select: { status: true } } },
    });
    if (!quote) throw notFound("Devis non trouvé.");
    if (quote.establishment.status !== "ACTIVE") throw conflict("Cet établissement n'est plus disponible sur la plateforme.", "HOTEL_UNAVAILABLE");

    const now = new Date();
    const startDate = new Date(input.startDate);
    const endDate = new Date(input.endDate);
    if (startDate < now) throw badRequest("La date de début est déjà passée.");
    if (quote.validUntil < now) throw conflict("Ce devis n'est plus valable.", "QUOTE_EXPIRED");
    // The price was set for the dates of the request: other dates need a new quote
    if (toMinute(startDate) < toMinute(quote.eventRequest.startDate) || toMinute(endDate) > toMinute(quote.eventRequest.endDate)) {
      throw badRequest("Ces dates dépassent celles de la demande. Le devis ne couvre que la période demandée.", "DATES_OUTSIDE_QUOTE");
    }

    if (input.meetingRoomId) {
      const room = await prisma.meetingRoom.findFirst({
        where: { id: input.meetingRoomId, establishmentId: quote.establishmentId, isActive: true },
      });
      if (!room) throw badRequest("Cette salle n'appartient pas à l'établissement du devis.");
    }

    const reservation = await prisma.$transaction(async (tx) => {
      await lockEstablishment(tx, quote.establishmentId);

      const current = await tx.quote.findUnique({ where: { id: quote.id }, select: { status: true } });
      if (!current || !["PENDING", "ACCEPTED"].includes(current.status)) {
        throw conflict("Ce devis n'est plus disponible.");
      }

      const sameQuote = await tx.reservation.findFirst({ where: { quoteId: quote.id, ...occupying(now) } });
      if (sameQuote) throw conflict("Une réservation est déjà en cours sur ce devis.");

      if (input.meetingRoomId) {
        const taken = await tx.reservation.findFirst({
          where: { meetingRoomId: input.meetingRoomId, ...overlapping(startDate, endDate), ...occupying(now) },
        });
        if (taken) {
          throw conflict("La salle sélectionnée est déjà sous option ou réservée pour ces dates.", "DOUBLE_BOOKING_CONFLICT");
        }
      }

      // Dates blocked by the hotel, for this room or for the whole establishment
      const blocked = await tx.availabilityBlock.findFirst({
        where: {
          establishmentId: quote.establishmentId,
          isBlocked: true,
          ...overlapping(startDate, endDate),
          OR: [{ meetingRoomId: null }, ...(input.meetingRoomId ? [{ meetingRoomId: input.meetingRoomId }] : [])],
        },
      });
      if (blocked) throw conflict("L'établissement n'est pas disponible à ces dates.", "DATES_BLOCKED");

      if (Number(quote.bedroomAmountCfa) > 0) {
        await assertBedroomsAvailable(tx, quote.establishmentId, quote.eventRequest.bedroomCount, startDate, endDate, now);
      }

      const optionExpiry = new Date(now.getTime() + (input.optionDurationHours || 48) * 3600 * 1000);
      const totalPrice = Number(quote.totalAmountCfa);

      const created = await tx.reservation.create({
        data: {
          bookingNumber: newReference("RES"),
          organizationId,
          establishmentId: quote.establishmentId,
          eventRequestId: quote.eventRequestId,
          quoteId: quote.id,
          meetingRoomId: input.meetingRoomId,
          startDate,
          endDate,
          totalPriceCfa: totalPrice,
          depositPriceCfa: Math.round(totalPrice * 0.3), // 30% required deposit
          status: "OPTION_HELD",
          optionExpiresAt: optionExpiry,
        },
        include: {
          organization: { select: { legalName: true, approvalProcessActive: true } },
          establishment: { select: { name: true, city: true, phone: true } },
          quote: { select: { quoteNumber: true, totalAmountCfa: true } },
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "HOLD_OPTION",
          entity: "Reservation",
          entityId: created.id,
          payloadAfter: JSON.stringify({ bookingNumber: created.bookingNumber, status: "OPTION_HELD", optionExpiresAt: optionExpiry }),
        },
      });

      return created;
    });

    await NotificationService.notifyHotels([reservation.establishmentId], "Option posée", `${reservation.organization.legalName} a posé une option (${reservation.bookingNumber}).`);
    await NotificationService.notifyOrganization(
      organizationId,
      "Réservation à valider",
      `L'option ${reservation.bookingNumber} chez ${reservation.establishment.name} attend votre validation.`,
      APPROVERS[reservation.organization.approvalProcessActive ? 1 : 3],
      user.userId
    );
    return reservation;
  }

  /**
   * Lists reservations for an organization or establishment context.
   */
  static async list(params: { organizationId?: string; establishmentId?: string; status?: string }) {
    // Without a tenant the filter would be empty and return everyone's reservations
    if (!params.organizationId && !params.establishmentId) throw forbidden("Aucune organisation ni hôtel associé.");
    const whereClause: any = {};
    if (params.organizationId) whereClause.organizationId = params.organizationId;
    else whereClause.establishmentId = params.establishmentId;
    if (params.status) whereClause.status = params.status;

    return await prisma.reservation.findMany({
      where: whereClause,
      include: {
        organization: { select: { legalName: true } },
        establishment: { select: { name: true, city: true } },
        quote: { select: { quoteNumber: true } },
        meetingRoom: { select: { name: true } },
        eventRequest: { select: { title: true, eventType: true } },
        approvals: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Gets details of a reservation.
   */
  static async getById(id: string, user: TokenPayload) {
    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        organization: true,
        establishment: true,
        eventRequest: true,
        quote: true,
        meetingRoom: true,
        approvals: {
          include: {
            approver: { select: { firstName: true, lastName: true } },
          },
        },
        invoices: true,
        // The operator's raw answers stay on the server
        payments: { select: { id: true, transactionRef: true, amountCfa: true, method: true, status: true, paymentUrl: true, paidAt: true, createdAt: true } },
        refunds: { orderBy: { createdAt: "asc" } },
        review: true,
      },
    });
    if (!reservation) throw notFound(NOT_FOUND);
    assertOwner(reservation, user, NOT_FOUND);
    const refundDueCfa = await refundDue(prisma, reservation);
    // Tells the hotel who will send the money back
    return { ...reservation, refundDueCfa, refundByPlatform: refundDueCfa > 0 && refundDueCfa <= (await heldByPlatform(prisma, id)) };
  }

  /**
   * Internal approval. With the workflow enabled: logistics, finance, then management, in that order,
   * and only the third signature confirms. Without it, a single approval confirms.
   */
  static async approve(input: SubmitApprovalInput, user: TokenPayload) {
    const organizationId = requireOrg(user);

    const result = await prisma.$transaction(async (tx) => {
      await lockReservation(tx, input.reservationId);
      const reservation = await tx.reservation.findFirst({
        where: { id: input.reservationId, organizationId },
        include: { organization: true, approvals: true, establishment: { select: { name: true } } },
      });
      if (!reservation) throw notFound(NOT_FOUND);
      if (!["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"].includes(reservation.status)) {
        throw conflict("Cette réservation n'attend plus de validation.");
      }
      if (reservation.optionExpiresAt && reservation.optionExpiresAt < new Date()) {
        throw conflict("Le délai de l'option est dépassé. Posez une nouvelle option.", "OPTION_EXPIRED");
      }

      const signed = reservation.approvals.filter((a) => a.action === "APPROVED").length;
      const level = reservation.organization.approvalProcessActive ? signed + 1 : 3;
      if (input.level !== level) {
        throw conflict(`La validation attendue est celle de niveau ${level} (${LEVEL_NAMES[level]}).`, "WRONG_LEVEL");
      }
      if (!APPROVERS[level].includes(user.orgRole as OrgRole)) {
        throw forbidden(`Votre rôle ne permet pas la validation « ${LEVEL_NAMES[level]} ».`);
      }

      await tx.reservationApproval.create({
        data: { reservationId: reservation.id, approverId: user.userId, level, action: input.action, comments: input.comments },
      });

      const rejected = input.action === "REJECTED";
      const status = rejected ? ("CANCELLED" as const) : level === 3 ? ("CONFIRMED" as const) : ("PENDING_INTERNAL_APPROVAL" as const);
      await tx.reservation.update({
        where: { id: reservation.id },
        data: {
          status,
          ...(rejected && { cancelledReason: `Rejeté au niveau de validation ${level}: ${input.comments || "Sans commentaire"}` }),
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: `RESERVATION_APPROVAL_L${level}`,
          entity: "Reservation",
          entityId: reservation.id,
          payloadAfter: JSON.stringify({ action: input.action, level }),
        },
      });

      return { reservation, status, level };
    });

    const { reservation, status, level } = result;
    const name = `${reservation.bookingNumber} (${reservation.establishment.name})`;
    if (status === "PENDING_INTERNAL_APPROVAL") {
      await NotificationService.notifyOrganization(organizationId, "Réservation à valider", `${name} attend la validation « ${LEVEL_NAMES[level + 1]} ».`, APPROVERS[level + 1], user.userId);
    } else {
      const confirmed = status === "CONFIRMED";
      await NotificationService.notifyHotels([reservation.establishmentId], confirmed ? "Réservation confirmée" : "Réservation annulée", `${reservation.organization.legalName}, ${reservation.bookingNumber}.`);
      await NotificationService.notifyOrganization(organizationId, confirmed ? "Réservation confirmée" : "Réservation rejetée", name, undefined, user.userId);
    }
    return { reservationId: reservation.id, action: input.action, level, status };
  }

  /**
   * Cancels a reservation.
   */
  static async cancel(reservationId: string, user: TokenPayload, reason?: string) {
    const { updated, due } = await prisma.$transaction(async (tx) => {
      await lockReservation(tx, reservationId);
      const reservation = await tx.reservation.findUnique({ where: { id: reservationId } });
      if (!reservation) throw notFound(NOT_FOUND);
      assertOwner(reservation, user, NOT_FOUND);
      if (["CANCELLED", "ACTIVITE_REALISEE", "CLOTUREE"].includes(reservation.status) || reservation.endDate < new Date()) {
        throw conflict("Cette réservation ne peut plus être annulée.");
      }

      const cancelled = await tx.reservation.update({
        where: { id: reservationId },
        data: { status: "CANCELLED", cancelledReason: reason || "Annulation demandée par l'utilisateur." },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "CANCEL_RESERVATION",
          entity: "Reservation",
          entityId: reservationId,
          payloadAfter: JSON.stringify({ status: "CANCELLED", reason }),
        },
      });

      return { updated: cancelled, due: await refundDue(tx, cancelled) };
    });

    const body = `${updated.bookingNumber}. Motif : ${updated.cancelledReason}`;
    await NotificationService.notifyHotels([updated.establishmentId], "Réservation annulée", body, undefined, user.userId);
    await NotificationService.notifyOrganization(updated.organizationId, "Réservation annulée", body, undefined, user.userId);
    if (due) {
      await NotificationService.notifyHotels([updated.establishmentId], "Remboursement à traiter", `${due} FCFA déjà reçus pour la réservation ${updated.bookingNumber}, annulée.`, ["HOTEL_ADMIN", "HOTEL_FINANCE"]);
    }
    return updated;
  }
}
