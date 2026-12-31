import { PrismaClient } from "@prisma/client";
import { prisma } from "../config/db";
import { isProduction } from "../config/env";
import { InitiatePaymentInput, RecordRefundInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { assertOwner, requireHotel } from "../utils/access";
import { AppError } from "../middlewares/error.middleware";
import { badRequest, conflict, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { lockReservation } from "./availability.service";
import { DEXPAY_MINIMUM_CFA, DexpayService } from "./dexpay.service";
import { NotificationService } from "./notification.service";

/** Sum of the payments actually received for a reservation. */
export async function amountPaid(db: Pick<PrismaClient, "payment">, reservationId: string): Promise<number> {
  const { _sum } = await db.payment.aggregate({ where: { reservationId, status: "SUCCESS" }, _sum: { amountCfa: true } });
  return Number(_sum.amountCfa ?? 0);
}

/** Money to give back: everything received once cancelled, otherwise the excess, minus what the hotel already settled. */
export async function refundDue(
  db: Pick<PrismaClient, "payment" | "refund">,
  reservation: { id: string; status: string; totalPriceCfa: unknown }
): Promise<number> {
  const paid = await amountPaid(db, reservation.id);
  const { _sum } = await db.refund.aggregate({ where: { reservationId: reservation.id }, _sum: { amountCfa: true, keptCfa: true } });
  const owed = reservation.status === "CANCELLED" ? paid : paid - Number(reservation.totalPriceCfa);
  return Math.max(0, owed - Number(_sum.amountCfa ?? 0) - Number(_sum.keptCfa ?? 0));
}

/** A payment that was started holds its amount this long. After that, it is considered abandoned. */
const PENDING_MINUTES = 30;
/** Paid on the DEXPAY page. The other methods (transfer, cheque, invoice) are settled outside the platform. */
const ONLINE_METHODS = ["MOBILE_MONEY_WAVE", "MOBILE_MONEY_ORANGE", "MOBILE_MONEY_FREE", "CREDIT_CARD"];
const DEXPAY = "DEXPAY";
/** Money received on the DEXPAY account of the platform, not by the hotel. */
export const HELD_BY_PLATFORM = { provider: DEXPAY, status: "SUCCESS" } as const;

/** What the platform still holds for a reservation, once the refunds already decided are taken out. */
export async function heldByPlatform(db: Pick<PrismaClient, "payment" | "refund">, reservationId: string): Promise<number> {
  const received = await db.payment.aggregate({ where: { reservationId, ...HELD_BY_PLATFORM }, _sum: { amountCfa: true } });
  const refunded = await db.refund.aggregate({ where: { reservationId, byPlatform: true }, _sum: { amountCfa: true } });
  return Number(received._sum.amountCfa ?? 0) - Number(refunded._sum.amountCfa ?? 0);
}

export class PaymentService {
  /**
   * Initiates a payment transaction (Mobile Money, Card, Transfer).
   */
  static async initiatePayment(input: InitiatePaymentInput, user: TokenPayload) {
    const transactionRef = newReference("PAY");
    const online = ONLINE_METHODS.includes(input.method);
    const viaDexpay = online && DexpayService.enabled;
    if (online && !viaDexpay && isProduction) {
      throw new AppError("Le paiement en ligne n'est pas encore disponible. Choisissez un virement ou un chèque.", 503, "PAYMENT_DISABLED");
    }
    if (viaDexpay && (!Number.isInteger(input.amountCfa) || input.amountCfa < DEXPAY_MINIMUM_CFA)) {
      throw badRequest(`Un paiement en ligne se fait en francs entiers, à partir de ${DEXPAY_MINIMUM_CFA} FCFA.`, "INVALID_AMOUNT");
    }

    const { payment, bookingNumber } = await prisma.$transaction(async (tx) => {
      // Two payments started together are checked one after the other
      await lockReservation(tx, input.reservationId);
      const reservation = await tx.reservation.findUnique({ where: { id: input.reservationId } });
      if (!reservation) throw notFound("Réservation non trouvée.");
      assertOwner(reservation, user, "Réservation non trouvée.");
      if (!["CONFIRMED", "DEPOSIT_PAID"].includes(reservation.status)) {
        throw conflict("Seule une réservation confirmée et non soldée peut être payée.");
      }
      const left = Number(reservation.totalPriceCfa) - (await amountPaid(tx, reservation.id));
      if (input.amountCfa > left) {
        throw badRequest(`Le montant dépasse le reste à payer (${left} FCFA).`, "AMOUNT_TOO_HIGH");
      }
      const { _sum } = await tx.payment.aggregate({
        where: { reservationId: reservation.id, status: "PENDING", createdAt: { gt: new Date(Date.now() - PENDING_MINUTES * 60_000) } },
        _sum: { amountCfa: true },
      });
      if (input.amountCfa > left - Number(_sum.amountCfa ?? 0)) {
        throw conflict(`Un paiement est déjà en cours pour cette réservation. Terminez-le, ou réessayez dans ${PENDING_MINUTES} minutes.`, "PAYMENT_IN_PROGRESS");
      }

      const payment = await tx.payment.create({
        data: {
          transactionRef,
          reservationId: input.reservationId,
          amountCfa: input.amountCfa,
          method: input.method,
          status: "PENDING",
          provider: viaDexpay ? DEXPAY : null,
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "INITIATE_PAYMENT",
          entity: "Payment",
          entityId: payment.id,
          payloadAfter: JSON.stringify({ transactionRef, amountCfa: input.amountCfa, method: input.method }),
        },
      });

      return { payment, bookingNumber: reservation.bookingNumber };
    });
    if (!viaDexpay) return { payment, paymentUrl: null };

    // Outside the transaction: a slow operator must not keep the reservation locked
    try {
      const session = await DexpayService.createSession({
        reference: transactionRef,
        label: `Réservation ${bookingNumber}`,
        amountCfa: input.amountCfa,
        reservationId: input.reservationId,
        expiresAt: new Date(payment.createdAt.getTime() + PENDING_MINUTES * 60_000),
      });
      const saved = await prisma.payment.update({ where: { id: payment.id }, data: { paymentUrl: session.payment_url } });
      return { payment: saved, paymentUrl: session.payment_url };
    } catch (err) {
      // Nobody received the payment page: the amount is released at once
      await prisma.payment.updateMany({ where: { id: payment.id, status: "PENDING" }, data: { status: "FAILED" } });
      throw err;
    }
  }

  /** Signed DEXPAY notification. It only says which payment to look at: the status is read from DEXPAY. */
  static async handleDexpayNotification(body: any) {
    const reference = body?.reference ?? body?.data?.reference;
    const payment = typeof reference === "string" ? await prisma.payment.findUnique({ where: { transactionRef: reference } }) : null;
    // Unknown reference: answered normally, otherwise DEXPAY would send it again
    if (payment?.provider === DEXPAY) await this.syncWithDexpay(payment, body);
    return { received: true };
  }

  /** Brings a payment in line with what DEXPAY says. */
  static async syncWithDexpay(payment: { id: string; transactionRef: string; amountCfa: unknown; status: string; createdAt: Date }, notification?: unknown) {
    if (payment.status === "SUCCESS") return;
    const { transactionRef } = payment;
    const session = await DexpayService.getSession(transactionRef);
    const expired = payment.createdAt.getTime() + PENDING_MINUTES * 60_000 < Date.now();
    if (session) {
      const problem = DexpayService.mismatch(session, { reference: transactionRef, amountCfa: Number(payment.amountCfa) });
      if (problem) {
        console.error(`🚨 Paiement ${transactionRef} non crédité : ${problem}`);
        await prisma.auditLog.create({ data: { action: "PAYMENT_MISMATCH", entity: "Payment", entityId: payment.id, payloadAfter: JSON.stringify({ transactionRef, problem }) } });
        return;
      }
      // A refund made at DEXPAY starts from money that was received
      if (["completed", "refund_pending", "refunded", "partially_refunded"].includes(session.status)) {
        await this.settle(transactionRef, "SUCCESS", { session, notification });
        return;
      }
    }
    const over = expired || (session && ["failed", "cancelled"].includes(session.status));
    if (over && payment.status === "PENDING") await this.settle(transactionRef, "FAILED", { session, notification });
  }

  /** Catches up with lost notifications. One failure does not stop the others. */
  static async syncPending() {
    if (!DexpayService.enabled) return;
    const open = await prisma.payment.findMany({
      // Given up here, a payment may still have been validated at the last second
      where: { provider: DEXPAY, OR: [{ status: "PENDING" }, { status: "FAILED", createdAt: { gt: new Date(Date.now() - 2 * PENDING_MINUTES * 60_000) } }] },
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    // Ten at a time: a slow operator must not hold up the rest for long
    for (let i = 0; i < open.length; i += 10) {
      await Promise.all(open.slice(i, i + 10).map((payment) =>
        this.syncWithDexpay(payment).catch((err) => console.error(`⚠️ Paiement ${payment.transactionRef} non vérifié : ${err.message}`))
      ));
    }
  }

  /** Development only: plays the operator for payments that do not go through DEXPAY. */
  static async simulate(transactionRef: string, status: "SUCCESS" | "FAILED") {
    const payment = await prisma.payment.findUnique({ where: { transactionRef }, select: { provider: true } });
    if (payment?.provider) throw conflict("Ce paiement passe par DEXPAY : validez-le sur sa page de test.", "NOT_SIMULATED");
    return this.settle(transactionRef, status, { simulation: true });
  }

  /**
   * Records the result of a payment.
   * Status and commission are computed from everything received so far, deposit included.
   */
  private static async settle(transactionRef: string, status: "SUCCESS" | "FAILED", providerRawData: object) {
    const found = await prisma.payment.findUnique({ where: { transactionRef }, select: { reservationId: true } });
    if (!found) throw notFound("Transaction introuvable.");

    const result = await prisma.$transaction(async (tx) => {
      await lockReservation(tx, found.reservationId);
      const payment = await tx.payment.findUniqueOrThrow({
        where: { transactionRef },
        include: { reservation: { include: { establishment: true } } },
      });
      // Providers may send the same notification twice
      if (payment.status === "SUCCESS" || payment.status === status) return null;

      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status,
          paidAt: status === "SUCCESS" ? new Date() : null,
          providerRaw: JSON.stringify(providerRawData),
        },
      });
      if (status !== "SUCCESS") return { payment, updatedPayment, overpaid: 0, cancelled: false };

      const total = Number(payment.reservation.totalPriceCfa);
      const paid = await amountPaid(tx, payment.reservationId);
      // Money already received cannot be refused: an abandoned payment validated late is recorded and reported
      const overpaid = Math.max(0, Math.min(paid - total, Number(payment.amountCfa)));
      if (overpaid) {
        await tx.auditLog.create({
          data: { action: "PAYMENT_OVERPAID", entity: "Payment", entityId: payment.id, payloadAfter: JSON.stringify({ transactionRef, overpaidCfa: overpaid }) },
        });
      }

      // A payment received after a cancellation is recorded (to be refunded) without reviving the reservation
      if (["CONFIRMED", "DEPOSIT_PAID"].includes(payment.reservation.status)) {
        await tx.reservation.update({
          where: { id: payment.reservationId },
          data: { status: paid >= total ? "FULLY_PAID" : "DEPOSIT_PAID" },
        });

        // Automatic Platform Commission Calculation based on Hotel Subscription Tier: 5%, 8%, 10%
        const tier = payment.reservation.establishment.subscriptionTier;
        const rate = tier === "PREMIUM" ? 5 : tier === "PROFESSIONNELLE" ? 8 : 10;
        const existing = await tx.commission.findUnique({ where: { reservationId: payment.reservationId } });
        // The rate of the first payment stays valid for the whole reservation
        const ratePercentage = existing?.ratePercentage ?? rate;
        const amountCfa = Math.round((Math.min(paid, total) * ratePercentage) / 100);
        await tx.commission.upsert({
          where: { reservationId: payment.reservationId },
          update: { amountCfa },
          create: {
            reservationId: payment.reservationId,
            establishmentId: payment.reservation.establishmentId,
            ratePercentage,
            amountCfa,
            isPaidToPlatform: false,
          },
        });
      }
      return { payment, updatedPayment, overpaid, cancelled: payment.reservation.status === "CANCELLED" };
    });

    if (!result) return { message: "Paiement déjà traité." };

    const { payment, updatedPayment, overpaid, cancelled } = result;
    const { organizationId, establishmentId, bookingNumber } = payment.reservation;
    const label = `${Number(payment.amountCfa)} FCFA, réservation ${bookingNumber}.`;
    if (status === "SUCCESS") {
      await NotificationService.notifyOrganization(organizationId, "Paiement reçu", label, ["ORG_ADMIN", "ORG_FINANCE"]);
      await NotificationService.notifyHotels([establishmentId], "Paiement reçu", label, ["HOTEL_ADMIN", "HOTEL_FINANCE", "HOTEL_RESERVATION"]);
      if (cancelled) {
        await NotificationService.notifyHotels([establishmentId], "Remboursement à traiter", `${Number(payment.amountCfa)} FCFA reçus après l'annulation. Réservation ${bookingNumber}.`, ["HOTEL_ADMIN", "HOTEL_FINANCE"]);
      } else if (overpaid) {
        const excess = `${overpaid} FCFA reçus en trop, à rembourser. Réservation ${bookingNumber}.`;
        await NotificationService.notifyOrganization(organizationId, "Trop-perçu", excess, ["ORG_ADMIN", "ORG_FINANCE"]);
        await NotificationService.notifyHotels([establishmentId], "Trop-perçu", excess, ["HOTEL_ADMIN", "HOTEL_FINANCE"]);
      }
    } else {
      await NotificationService.notifyOrganization(organizationId, "Paiement échoué", label, ["ORG_ADMIN", "ORG_FINANCE"]);
    }
    return updatedPayment;
  }

  /**
   * The hotel decides what goes back to the client, and what it keeps under its cancellation policy.
   * Whoever holds the money sends it, by hand: DEXPAY documents no refund call.
   */
  static async recordRefund(input: RecordRefundInput, user: TokenPayload) {
    const establishmentId = requireHotel(user);
    const { refund, reservation, left, byPlatform } = await prisma.$transaction(async (tx) => {
      await lockReservation(tx, input.reservationId);
      const reservation = await tx.reservation.findFirst({ where: { id: input.reservationId, establishmentId } });
      if (!reservation) throw notFound("Réservation non trouvée.");
      const due = await refundDue(tx, reservation);
      if (due <= 0) throw conflict("Aucun remboursement n'est dû pour cette réservation.", "NOTHING_TO_REFUND");
      if (input.keptCfa > 0 && reservation.status !== "CANCELLED") {
        throw badRequest("Un trop-perçu doit être remboursé en entier.", "OVERPAYMENT_NOT_KEEPABLE");
      }
      if (input.amountCfa + input.keptCfa > due) throw badRequest(`Le total dépasse le montant à traiter (${due} FCFA).`, "AMOUNT_TOO_HIGH");

      const byPlatform = input.amountCfa > 0 && input.amountCfa <= (await heldByPlatform(tx, reservation.id));
      const refund = await tx.refund.create({
        data: { reservationId: reservation.id, amountCfa: input.amountCfa, keptCfa: input.keptCfa, note: input.note, byPlatform },
      });

      // The platform only takes its share of what the hotel really keeps
      const commission = await tx.commission.findUnique({ where: { reservationId: reservation.id } });
      if (commission) {
        const { _sum } = await tx.refund.aggregate({ where: { reservationId: reservation.id }, _sum: { amountCfa: true } });
        const net = (await amountPaid(tx, reservation.id)) - Number(_sum.amountCfa ?? 0);
        const base = Math.min(net, Number(reservation.totalPriceCfa));
        await tx.commission.update({ where: { id: commission.id }, data: { amountCfa: Math.round((base * commission.ratePercentage) / 100) } });
      }

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "RECORD_REFUND",
          entity: "Reservation",
          entityId: reservation.id,
          payloadAfter: JSON.stringify({ amountCfa: input.amountCfa, keptCfa: input.keptCfa, note: input.note }),
        },
      });
      return { refund, reservation, byPlatform, left: due - input.amountCfa - input.keptCfa };
    });

    const kept = input.keptCfa ? ` ${input.keptCfa} FCFA conservés par l'établissement. Motif : ${input.note}` : "";
    await NotificationService.notifyOrganization(
      reservation.organizationId,
      byPlatform ? "Remboursement accepté" : input.amountCfa ? "Remboursement enregistré" : "Annulation sans remboursement",
      `${input.amountCfa} FCFA ${byPlatform ? "vous seront remboursés par SeminairePro" : "remboursés"}, réservation ${reservation.bookingNumber}.${kept}`,
      ["ORG_ADMIN", "ORG_FINANCE"]
    );
    if (byPlatform) await NotificationService.notifyPlatform("Remboursement à envoyer", `${input.amountCfa} FCFA à rendre au client, réservation ${reservation.bookingNumber}.`);
    return { refund, refundDueCfa: left };
  }

  /**
   * Queries status of a payment transaction.
   */
  static async getStatus(transactionRef: string, user: TokenPayload) {
    const read = () => prisma.payment.findUnique({
      where: { transactionRef },
      select: {
        id: true, transactionRef: true, reservationId: true, amountCfa: true, method: true, status: true, provider: true, paymentUrl: true, paidAt: true, createdAt: true,
        reservation: { select: { bookingNumber: true, status: true, totalPriceCfa: true, organizationId: true, establishmentId: true } },
      },
    });
    const payment = await read();

    if (!payment) {
      throw notFound("Transaction non trouvée.");
    }
    assertOwner(payment.reservation, user, "Transaction non trouvée.");
    if (payment.provider !== DEXPAY || payment.status !== "PENDING") return payment;
    // The known status stays displayed if DEXPAY does not answer
    await this.syncWithDexpay(payment).catch(() => {});
    return read();
  }
}
