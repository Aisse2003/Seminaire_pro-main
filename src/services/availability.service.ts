import { Prisma } from "@prisma/client";
import { prisma } from "../config/db";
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
