import { prisma } from "../config/db";
import { expireOptions } from "./availability.service";
import { NotificationService } from "./notification.service";
import { PaymentService } from "./payment.service";

const HOUR = 3600 * 1000;

/** Runs `send` only once per record: the audit log keeps track of what has already been sent. */
async function once(action: string, entity: string, entityId: string, send: () => Promise<void>) {
  if (await prisma.auditLog.findFirst({ where: { action, entityId }, select: { id: true } })) return;
  await prisma.auditLog.create({ data: { action, entity, entityId } });
  await send();
}

/** Reminds the hotels that have not answered, one day before the deadline. */
async function remindHotels(now: Date) {
  const requests = await prisma.eventRequest.findMany({
    where: { status: "SENT", responseDeadline: { gt: now, lte: new Date(now.getTime() + 24 * HOUR) } },
    include: { targets: true, quotes: { select: { establishmentId: true } } },
  });
  for (const r of requests) {
    const answered = r.quotes.map((q) => q.establishmentId);
    const waiting = r.targets.filter((t) => !t.declinedAt && !answered.includes(t.establishmentId)).map((t) => t.establishmentId);
    if (!waiting.length) continue;
    await once("AUTO_REMINDER", "EventRequest", r.id, () =>
      NotificationService.notifyHotels(waiting, "Dernier jour pour répondre", `La demande « ${r.title} » (${r.referenceNumber}) attend votre devis.`, ["HOTEL_ADMIN", "HOTEL_COMMERCIAL"])
    );
  }
}

/** Reminds both sides three days before the event. */
async function remindEvents(now: Date) {
  const soon = await prisma.reservation.findMany({
    where: { status: { in: ["CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID"] }, startDate: { gt: now, lte: new Date(now.getTime() + 72 * HOUR) } },
    include: { establishment: { select: { name: true } }, organization: { select: { legalName: true } }, eventRequest: { select: { title: true } } },
  });
  for (const r of soon) {
    await once("EVENT_REMINDER", "Reservation", r.id, async () => {
      const title = "Votre événement approche";
      await NotificationService.notifyOrganization(r.organizationId, title, `« ${r.eventRequest.title} » chez ${r.establishment.name} commence dans moins de 3 jours (${r.bookingNumber}).`);
      await NotificationService.notifyHotels([r.establishmentId], title, `${r.organization.legalName}, « ${r.eventRequest.title} », commence dans moins de 3 jours (${r.bookingNumber}).`);
    });
  }
}

/** A fully paid event that is over becomes "réalisée", and the organization is asked for a review. */
async function completeEvents(now: Date) {
  const done = await prisma.reservation.findMany({
    where: { status: "FULLY_PAID", endDate: { lt: now } },
    include: { establishment: { select: { name: true } } },
  });
  for (const r of done) {
    const { count } = await prisma.reservation.updateMany({ where: { id: r.id, status: "FULLY_PAID" }, data: { status: "ACTIVITE_REALISEE" } });
    if (count) {
      await NotificationService.notifyOrganization(r.organizationId, "Donnez votre avis", `Comment s'est passé votre événement chez ${r.establishment.name} ? (${r.bookingNumber})`, ["ORG_ADMIN", "ORG_REQUESTER"]);
    }
  }
}

/** Requests whose deadline has passed without any quote are closed as expired. */
async function expireRequests(now: Date) {
  await prisma.eventRequest.updateMany({ where: { status: "SENT", responseDeadline: { lt: now }, quotes: { none: {} } }, data: { status: "EXPIRED" } });
}

export async function runMaintenance() {
  const now = new Date();
  await expireOptions();
  await remindHotels(now);
  await remindEvents(now);
  await completeEvents(now);
  await expireRequests(now);
  await PaymentService.syncPending();
}
