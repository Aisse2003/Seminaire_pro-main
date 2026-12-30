import { Prisma } from "@prisma/client";
import { prisma } from "../config/db";
import { conflict } from "../utils/errors";
import { NotificationService } from "./notification.service";

type Tx = Prisma.TransactionClient;

/** Reservations that really occupy a room: paid or confirmed ones, and options still within their delay. */
export function occupying(now = new Date()): Prisma.ReservationWhereInput {
  return {
    OR: [
      { status: { in: ["CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID"] } },
      {
        status: { in: ["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"] },
        OR: [{ optionExpiresAt: null }, { optionExpiresAt: { gt: now } }],
      },
    ],
  };
}

export const overlapping = (startDate: Date, endDate: Date) => ({ startDate: { lt: endDate }, endDate: { gt: startDate } });

/**
 * Makes concurrent bookings for the same hotel wait for each other.
 * Must be the first query of the transaction, before any availability check.
 */
export async function lockEstablishment(tx: Tx, establishmentId: string) {
  await tx.$queryRaw`SELECT id FROM establishments WHERE id = ${establishmentId} FOR NO KEY UPDATE`;
}

export async function lockReservation(tx: Tx, reservationId: string) {
  await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId} FOR UPDATE`;
}

const DAY = 24 * 3600 * 1000;

/** Nights from the first to the last day, at least one. Senegal is on UTC all year. */
export function nights(startDate: Date, endDate: Date) {
  const from = Math.floor(startDate.getTime() / DAY);
  return { from, to: Math.max(from + 1, Math.floor(endDate.getTime() / DAY)) };
}

/** Bedrooms declared by the hotel, all types together. */
export async function bedroomStock(db: Pick<Tx, "bedroom">, establishmentId: string): Promise<number> {
  const { _sum } = await db.bedroom.aggregate({ where: { establishmentId }, _sum: { stockQuantity: true } });
  return _sum.stockQuantity ?? 0;
}

/**
 * Refuses a booking when the hotel would run out of bedrooms on one of its nights.
 * Only the bookings whose quote charges for bedrooms use the stock. The hotel row must be locked first.
 */
export async function assertBedroomsAvailable(tx: Tx, establishmentId: string, needed: number, startDate: Date, endDate: Date, now = new Date()) {
  if (needed <= 0) return;
  const stock = await bedroomStock(tx, establishmentId);
  const wanted = nights(startDate, endDate);
  const others = (
    await tx.reservation.findMany({
      where: {
        establishmentId,
        quote: { bedroomAmountCfa: { gt: 0 } },
        // Whole days: two events on the same day share the same night
        ...overlapping(new Date(wanted.from * DAY), new Date((wanted.to + 1) * DAY)),
        ...occupying(now),
      },
      select: { startDate: true, endDate: true, eventRequest: { select: { bedroomCount: true } } },
    })
  ).map((r) => ({ ...nights(r.startDate, r.endDate), count: r.eventRequest.bedroomCount }));

  for (let night = wanted.from; night < wanted.to; night++) {
    const used = others.filter((o) => o.from <= night && night < o.to).reduce((sum, o) => sum + o.count, 0);
    if (used + needed > stock) {
      const left = Math.max(0, stock - used);
      const day = new Date(night * DAY).toLocaleDateString("fr-FR", { timeZone: "UTC" });
      throw conflict(`Il ne reste pas assez de chambres pour la nuit du ${day} : ${needed} demandées, ${left} libres.`, "BEDROOMS_UNAVAILABLE");
    }
  }
}

/** Cancels the options whose delay is over and tells both sides. */
export async function expireOptions() {
  const now = new Date();
  const late = { status: { in: ["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"] as const }, optionExpiresAt: { lte: now } };
  const where = { ...late, status: { in: [...late.status.in] } };
  const expired = await prisma.reservation.findMany({ where, select: { id: true, bookingNumber: true, organizationId: true, establishmentId: true } });

  for (const r of expired) {
    // Same conditions again: the reservation may have been confirmed in the meantime
    const { count } = await prisma.reservation.updateMany({
      where: { id: r.id, ...where },
      data: { status: "CANCELLED", cancelledReason: "Option expirée : le délai de validation est dépassé." },
    });
    if (!count) continue;
    const body = `L'option ${r.bookingNumber} n'a pas été validée à temps. La salle est de nouveau disponible.`;
    await NotificationService.notifyOrganization(r.organizationId, "Option expirée", body);
    await NotificationService.notifyHotels([r.establishmentId], "Option expirée", body);
  }
  return expired.length;
}
