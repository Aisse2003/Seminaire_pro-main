import { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../config/db";
import { TokenPayload } from "../utils/auth";
import { requireHotel } from "../utils/access";
import { badRequest, conflict, notFound } from "../utils/errors";
import { lockEstablishment } from "./availability.service";
import { NotificationService } from "./notification.service";
import { HELD_BY_PLATFORM } from "./payment.service";

const sum = (list: { amountCfa: unknown }[]) => list.reduce((total, x) => total + Number(x.amountCfa), 0);
const francs = (amount: number) => `${amount.toLocaleString("fr-FR")} FCFA`;

/**
 * READY: the event is over, or it was cancelled and the hotel decided the refund.
 * LATER: the event has not taken place. WAITING: cancelled, the hotel has not decided the refund.
 */
type State = "READY" | "LATER" | "WAITING";

/**
 * What the platform owes to hotels, reservation by reservation. It only counts the money received through DEXPAY:
 * received - refunds sent by the platform - commission - already paid out.
 * An amount is negative when a refund was decided after the payout: it is deducted from the next one.
 */
async function balances(db: PrismaClient | Prisma.TransactionClient, establishmentId?: string) {
  const reservations = await db.reservation.findMany({
    where: { establishmentId, payments: { some: HELD_BY_PLATFORM } },
    select: {
      id: true, bookingNumber: true, establishmentId: true, endDate: true, status: true, totalPriceCfa: true,
      payments: { where: { status: "SUCCESS" }, select: { amountCfa: true, provider: true } },
      refunds: { select: { amountCfa: true, keptCfa: true, byPlatform: true } },
      commission: { select: { amountCfa: true } },
      payoutLines: { select: { amountCfa: true } },
    },
    orderBy: { endDate: "asc" },
  });
  return reservations.map((r) => {
    const cancelled = r.status === "CANCELLED";
    const paid = sum(r.payments);
    const receivedCfa = sum(r.payments.filter((p) => p.provider === HELD_BY_PLATFORM.provider));
    const settled = sum(r.refunds) + r.refunds.reduce((total, x) => total + Number(x.keptCfa), 0);
    // Money to give back that the hotel has not dealt with yet: it never goes to the hotel
    const undecided = Math.max(0, (cancelled ? paid : paid - Number(r.totalPriceCfa)) - settled);
    const refundedCfa = sum(r.refunds.filter((x) => x.byPlatform)) + undecided;
    const commissionCfa = Number(r.commission?.amountCfa ?? 0);
    const paidOutCfa = sum(r.payoutLines);
    const state: State = cancelled ? (undecided ? "WAITING" : "READY") : r.endDate < new Date() ? "READY" : "LATER";
    return {
      reservationId: r.id, establishmentId: r.establishmentId, bookingNumber: r.bookingNumber, endDate: r.endDate, state,
      receivedCfa, refundedCfa, commissionCfa, paidOutCfa,
      amountCfa: state === "WAITING" ? 0 : receivedCfa - refundedCfa - commissionCfa - paidOutCfa,
    };
  }).filter((line) => line.amountCfa !== 0 || line.state === "WAITING");
}
const total = (lines: { state: State; amountCfa: number }[], state: State) => sum(lines.filter((l) => l.state === state));

export class PayoutService {
  /** Money to send, by hotel and by client, and the latest payouts. */
  static async overview() {
    const [lines, refunds, history] = await Promise.all([
      balances(prisma),
      prisma.refund.findMany({
        where: { byPlatform: true, sentAt: null },
        select: {
          id: true, amountCfa: true, note: true, createdAt: true,
          reservation: {
            select: {
              id: true, bookingNumber: true, establishment: { select: { name: true } },
              organization: { select: { legalName: true, users: { where: { role: { in: ["ORG_ADMIN", "ORG_FINANCE"] } }, take: 1, select: { user: { select: { firstName: true, lastName: true, phone: true, email: true } } } } } },
              payments: { where: HELD_BY_PLATFORM, select: { transactionRef: true, method: true, amountCfa: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.payout.findMany({ include: { establishment: { select: { name: true } }, lines: { select: { amountCfa: true, reservation: { select: { bookingNumber: true } } } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    const hotels = await prisma.establishment.findMany({
      where: { id: { in: [...new Set(lines.map((l) => l.establishmentId))] } },
      select: { id: true, name: true, city: true, phone: true, email: true },
      orderBy: { name: "asc" },
    });
    return {
      hotels: hotels.map((hotel) => {
        const own = lines.filter((l) => l.establishmentId === hotel.id);
        return { ...hotel, readyCfa: total(own, "READY"), laterCfa: total(own, "LATER"), lines: own };
      }).sort((a, b) => b.readyCfa - a.readyCfa),
      refunds,
      history,
    };
  }

  /** What one hotel will receive, and what it already received. */
  static async forHotel(user: TokenPayload) {
    const establishmentId = requireHotel(user);
    const [lines, history] = await Promise.all([
      balances(prisma, establishmentId),
      prisma.payout.findMany({ where: { establishmentId }, include: { lines: { select: { amountCfa: true, reservation: { select: { bookingNumber: true } } } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    ]);
    return { readyCfa: total(lines, "READY"), laterCfa: total(lines, "LATER"), lines, history };
  }

  /** Records money sent to a hotel for everything that is ready. The transfer itself is made by hand. */
  static async record(input: { establishmentId: string; amountCfa: number; note: string }, user: TokenPayload) {
    const { establishmentId, amountCfa, note } = input;
    const payout = await prisma.$transaction(async (tx) => {
      // Two payouts recorded together, or a refund decided meanwhile, are handled one after the other
      await lockEstablishment(tx, establishmentId);
      await tx.$queryRaw`SELECT id FROM reservations WHERE "establishmentId" = ${establishmentId} ORDER BY id FOR UPDATE`;
      const ready = (await balances(tx, establishmentId)).filter((l) => l.state === "READY");
      const due = sum(ready);
      if (due <= 0) throw conflict("Rien n'est à reverser à cet établissement pour le moment.", "NOTHING_TO_PAY_OUT");
      if (due !== amountCfa) throw conflict(`Le montant à reverser a changé : ${francs(due)}. Rechargez la page avant de noter l'envoi.`, "AMOUNT_CHANGED");

      const payout = await tx.payout.create({
        data: { establishmentId, amountCfa, note, lines: { create: ready.map((l) => ({ reservationId: l.reservationId, amountCfa: l.amountCfa })) } },
      });
      // The platform kept its commission before sending the rest
      await tx.commission.updateMany({ where: { reservationId: { in: ready.map((l) => l.reservationId) } }, data: { isPaidToPlatform: true } });
      await tx.auditLog.create({ data: { userId: user.userId, action: "RECORD_PAYOUT", entity: "Establishment", entityId: establishmentId, payloadAfter: JSON.stringify({ amountCfa, note }) } });
      return payout;
    });
    await NotificationService.notifyHotels([establishmentId], "Reversement envoyé", `${francs(amountCfa)} envoyés par SeminairePro. Référence : ${note}`, ["HOTEL_ADMIN", "HOTEL_FINANCE"]);
    return payout;
  }

  /** Records that the platform gave the money back to the client. */
  static async refundSent(id: string, note: string, user: TokenPayload) {
    const refund = await prisma.$transaction(async (tx) => {
      const { count } = await tx.refund.updateMany({ where: { id, byPlatform: true, sentAt: null }, data: { sentAt: new Date(), sentNote: note } });
      const refund = await tx.refund.findUnique({ where: { id }, include: { reservation: { select: { organizationId: true, bookingNumber: true } } } });
      if (!refund) throw notFound("Remboursement non trouvé.");
      if (!refund.byPlatform) throw badRequest("Ce remboursement est fait par l'établissement.", "NOT_HELD_BY_PLATFORM");
      if (!count) throw conflict("Ce remboursement est déjà noté comme envoyé.", "ALREADY_SENT");
      await tx.auditLog.create({ data: { userId: user.userId, action: "REFUND_SENT", entity: "Refund", entityId: id, payloadAfter: JSON.stringify({ amountCfa: Number(refund.amountCfa), note }) } });
      return refund;
    });
    await NotificationService.notifyOrganization(refund.reservation.organizationId, "Remboursement envoyé", `${francs(Number(refund.amountCfa))} envoyés par SeminairePro, réservation ${refund.reservation.bookingNumber}. Référence : ${note}`, ["ORG_ADMIN", "ORG_FINANCE"]);
    return { id };
  }
}
