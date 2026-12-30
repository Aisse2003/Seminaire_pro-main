import { PrismaClient } from "@prisma/client";
import { prisma } from "../config/db";
import { InitiatePaymentInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { assertOwner } from "../utils/access";
import { badRequest, conflict, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { lockReservation } from "./availability.service";
import { NotificationService } from "./notification.service";

/** Sum of the payments actually received for a reservation. */
export async function amountPaid(db: Pick<PrismaClient, "payment">, reservationId: string): Promise<number> {
  const { _sum } = await db.payment.aggregate({ where: { reservationId, status: "SUCCESS" }, _sum: { amountCfa: true } });
  return Number(_sum.amountCfa ?? 0);
}

export class PaymentService {
  /**
   * Initiates a payment transaction (Mobile Money, Card, Transfer).
   */
  static async initiatePayment(input: InitiatePaymentInput, user: TokenPayload) {
    const reservation = await prisma.reservation.findUnique({ where: { id: input.reservationId } });
    if (!reservation) throw notFound("Réservation non trouvée.");
    assertOwner(reservation, user, "Réservation non trouvée.");
    if (!["CONFIRMED", "DEPOSIT_PAID"].includes(reservation.status)) {
      throw conflict("Seule une réservation confirmée et non soldée peut être payée.");
    }
    const left = Number(reservation.totalPriceCfa) - (await amountPaid(prisma, reservation.id));
    if (input.amountCfa > left) {
      throw badRequest(`Le montant dépasse le reste à payer (${left} FCFA).`, "AMOUNT_TOO_HIGH");
    }

    const transactionRef = newReference("PAY");

    return await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          transactionRef,
          reservationId: input.reservationId,
          amountCfa: input.amountCfa,
          method: input.method,
          status: "PENDING",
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

      // Simulation response for Payment Gateway Checkout
      return {
        payment,
        paymentUrl: `https://checkout.seminairepro.sn/pay/${transactionRef}`,
        checkoutInstruction: `Effectuez votre paiement via ${input.method} en validant la demande sur votre téléphone (${input.customerPhone || "numéro associé"}).`,
      };
    });
  }

  /**
   * Processes signed gateway webhooks (Wave / Orange Money callback).
   * Status and commission are computed from everything received so far, deposit included.
   */
  static async handleWebhook(transactionRef: string, status: "SUCCESS" | "FAILED", providerRawData?: any) {
    const found = await prisma.payment.findUnique({ where: { transactionRef }, select: { reservationId: true } });
    if (!found) throw notFound("Transaction introuvable.");

    const result = await prisma.$transaction(async (tx) => {
      await lockReservation(tx, found.reservationId);
      const payment = await tx.payment.findUniqueOrThrow({
        where: { transactionRef },
        include: { reservation: { include: { establishment: true } } },
      });
      // Providers may send the same notification twice
      if (payment.status === "SUCCESS") return null;

      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status,
          paidAt: status === "SUCCESS" ? new Date() : null,
          providerRaw: JSON.stringify(providerRawData || {}),
        },
      });
      if (status !== "SUCCESS") return { payment, updatedPayment, paid: 0 };

      const paid = await amountPaid(tx, payment.reservationId);

      // A payment received after a cancellation is recorded (to be refunded) without reviving the reservation
      if (["CONFIRMED", "DEPOSIT_PAID"].includes(payment.reservation.status)) {
        await tx.reservation.update({
          where: { id: payment.reservationId },
          data: { status: paid >= Number(payment.reservation.totalPriceCfa) ? "FULLY_PAID" : "DEPOSIT_PAID" },
        });

        // Automatic Platform Commission Calculation based on Hotel Subscription Tier: 5%, 8%, 10%
        const tier = payment.reservation.establishment.subscriptionTier;
        const rate = tier === "PREMIUM" ? 5 : tier === "PROFESSIONNELLE" ? 8 : 10;
        const existing = await tx.commission.findUnique({ where: { reservationId: payment.reservationId } });
        // The rate of the first payment stays valid for the whole reservation
        const ratePercentage = existing?.ratePercentage ?? rate;
        const amountCfa = Math.round((paid * ratePercentage) / 100);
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
      return { payment, updatedPayment, paid };
    });

    if (!result) return { message: "Paiement déjà validé." };

    const { payment, updatedPayment } = result;
    const { organizationId, establishmentId, bookingNumber } = payment.reservation;
    const label = `${Number(payment.amountCfa)} FCFA, réservation ${bookingNumber}.`;
    if (status === "SUCCESS") {
      await NotificationService.notifyOrganization(organizationId, "Paiement reçu", label, ["ORG_ADMIN", "ORG_FINANCE"]);
      await NotificationService.notifyHotels([establishmentId], "Paiement reçu", label, ["HOTEL_ADMIN", "HOTEL_FINANCE", "HOTEL_RESERVATION"]);
    } else {
      await NotificationService.notifyOrganization(organizationId, "Paiement échoué", label, ["ORG_ADMIN", "ORG_FINANCE"]);
    }
    return updatedPayment;
  }

  /**
   * Queries status of a payment transaction.
   */
  static async getStatus(transactionRef: string, user: TokenPayload) {
    const payment = await prisma.payment.findUnique({
      where: { transactionRef },
      include: {
        reservation: {
          select: { bookingNumber: true, status: true, totalPriceCfa: true, organizationId: true, establishmentId: true },
        },
      },
    });

    if (!payment) {
      throw notFound("Transaction non trouvée.");
    }
    assertOwner(payment.reservation, user, "Transaction non trouvée.");

    return payment;
  }
}
