import PDFDocument from "pdfkit";
import { prisma } from "../config/db";
import { TokenPayload } from "../utils/auth";
import { assertOwner } from "../utils/access";
import { conflict, notFound } from "../utils/errors";
import { newReference } from "../utils/reference";
import { lockReservation } from "./availability.service";
import { amountPaid } from "./payment.service";

/** Documents of a reservation: title, prefix of the unique number. */
export const DOCUMENTS = {
  PRO_FORMA: { title: "Facture pro forma", prefix: "PRO" },
  FACTURE_DEFINITIVE: { title: "Facture définitive", prefix: "FAC" },
  BON_DE_RESERVATION: { title: "Bon de réservation", prefix: "BR" },
  RECU_PAIEMENT: { title: "Reçu de paiement", prefix: "REC" },
  ATTESTATION_SERVICE_FAIT: { title: "Attestation de service fait", prefix: "ATT" },
} as const;
export type InvoiceType = keyof typeof DOCUMENTS;

export class InvoiceService {
  /**
   * Generates or fetches a Pro Forma or Final Invoice for a reservation.
   * Calculates HT, VAT (18% Senegal standard rate), and TTC.
   */
  static async getOrGenerateInvoice(reservationId: string, type: InvoiceType, user: TokenPayload) {
    return await prisma.$transaction(async (tx) => {
      await lockReservation(tx, reservationId); // two clicks must not create two invoices
      const reservation = await tx.reservation.findUnique({ where: { id: reservationId }, include: { invoices: true } });
      if (!reservation) throw notFound("Réservation non trouvée.");
      assertOwner(reservation, user, "Réservation non trouvée.");

      const existingInvoice = reservation.invoices.find((inv) => inv.type === type);
      if (existingInvoice) return existingInvoice;

      if (reservation.status === "CANCELLED") throw conflict("Cette réservation est annulée.");
      const paid = await amountPaid(tx, reservationId);
      const settled = paid >= Number(reservation.totalPriceCfa);
      const confirmed = !["DRAFT", "PENDING_INTERNAL_APPROVAL", "OPTION_HELD"].includes(reservation.status);
      if (type === "FACTURE_DEFINITIVE" && !settled) {
        throw conflict("La facture définitive est disponible après le paiement complet.");
      }
      if (type === "BON_DE_RESERVATION" && !confirmed) {
        throw conflict("Le bon de réservation est disponible après la confirmation.");
      }
      if (type === "RECU_PAIEMENT" && paid <= 0) {
        throw conflict("Aucun paiement n'a encore été reçu.");
      }
      if (type === "ATTESTATION_SERVICE_FAIT" && (!settled || reservation.endDate > new Date())) {
        throw conflict("L'attestation est disponible après l'événement et le paiement complet.");
      }

      // Amount calculations (18% TVA Sénégalaise)
      const amountTtc = Number(reservation.totalPriceCfa);
      const amountHt = Math.round(amountTtc / 1.18);
      const invoiceNumber = newReference(DOCUMENTS[type].prefix);
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 30); // 30 days due date

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          reservationId,
          type,
          amountHtCfa: amountHt,
          vatAmountCfa: amountTtc - amountHt,
          amountTtcCfa: amountTtc,
          pdfUrl: `/invoices/${reservationId}/pdf?type=${type}`,
          dueDate,
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "GENERATE_INVOICE",
          entity: "Invoice",
          entityId: invoice.id,
          payloadAfter: JSON.stringify({ invoiceNumber, type, amountTtcCfa: amountTtc }),
        },
      });

      return invoice;
    });
  }

  /** Builds the PDF on request: nothing is stored on disk. */
  static async generatePdf(reservationId: string, type: InvoiceType, user: TokenPayload) {
    const invoice = await this.getOrGenerateInvoice(reservationId, type, user);
    const r = await prisma.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: { organization: true, establishment: true, quote: true, meetingRoom: true, eventRequest: true, payments: { where: { status: "SUCCESS" }, orderBy: { paidAt: "asc" } } },
    });

    const money = (v: unknown) => `${Math.round(Number(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")} FCFA`;
    const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Africa/Dakar", day: "2-digit", month: "2-digit", year: "numeric" });

    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: invoice.invoiceNumber, Author: "SeminairePro" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
    });

    const left = 50;
    const width = 495;
    doc.font("Helvetica-Bold").fontSize(14).fillColor("#0b4f5c").text("SeminairePro", left, 50);
    doc.fillColor("#10292e").fontSize(22).text(DOCUMENTS[type].title, left, 90);
    doc.font("Helvetica").fontSize(11).text(`${invoice.invoiceNumber} du ${day(invoice.issuedAt)}`, left, 120);

    const party = (title: string, lines: (string | null | undefined | false)[], x: number) => {
      doc.font("Helvetica-Bold").fontSize(11).text(title, x, 160, { width: 230 });
      doc.font("Helvetica").text(lines.filter(Boolean).join("\n"), x, 177, { width: 230 });
      return doc.y;
    };
    const { establishment: e, organization: o } = r;
    const bottom = Math.max(
      party("Établissement", [e.name, `${e.address}, ${e.city}`, e.phone, e.ninea && `NINEA ${e.ninea}`], left),
      party("Client", [o.legalName, `${o.address}, ${o.city}`, o.ninea && `NINEA ${o.ninea}`], left + 255)
    );

    doc.text(
      `${r.eventRequest.title}, du ${day(r.startDate)} au ${day(r.endDate)}. Réservation ${r.bookingNumber}, devis ${r.quote.quoteNumber}.`,
      left,
      bottom + 22,
      { width }
    );

    let y = doc.y + 22;
    const line = (label: string, value: string, bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").text(label, left, y, { width: 330 });
      const next = doc.y;
      doc.text(value, left + 335, y, { width: 160, align: "right" });
      y = Math.max(next, doc.y) + 8;
      doc.moveTo(left, y - 3).lineTo(left + width, y - 3).lineWidth(bold ? 1 : 0.5).strokeColor("#c9d8d9").stroke();
      y += 5;
    };
    if (type === "PRO_FORMA" || type === "FACTURE_DEFINITIVE") {
      line("Prestation", "Montant TTC", true);
      line(`Location de salle${r.meetingRoom ? ` (${r.meetingRoom.name})` : ""}`, money(r.quote.roomAmountCfa));
      if (Number(r.quote.bedroomAmountCfa)) line("Hébergement", money(r.quote.bedroomAmountCfa));
      if (Number(r.quote.cateringAmountCfa)) line("Restauration", money(r.quote.cateringAmountCfa));
      if (Number(r.quote.discountCfa)) line("Remise", `- ${money(r.quote.discountCfa)}`);
      line("Montant hors taxes", money(invoice.amountHtCfa));
      line("TVA 18 %", money(invoice.vatAmountCfa));
      line("Total TTC", money(invoice.amountTtcCfa), true);
    } else if (type === "RECU_PAIEMENT") {
      line("Paiement reçu", "Montant", true);
      for (const p of r.payments) line(`${p.transactionRef}, le ${day(p.paidAt ?? p.createdAt)}`, money(p.amountCfa));
      const paid = r.payments.reduce((sum, p) => sum + Number(p.amountCfa), 0);
      line("Total reçu", money(paid), true);
      line("Reste à payer", money(Math.max(0, Number(r.totalPriceCfa) - paid)));
    } else if (type === "BON_DE_RESERVATION") {
      line("Prestation réservée", "Détail", true);
      line("Salle", r.meetingRoom?.name ?? "Sans salle");
      line("Participants", String(r.eventRequest.participantCount));
      line("Chambres", String(r.eventRequest.bedroomCount));
      line("Montant total TTC", money(r.totalPriceCfa), true);
      if (e.cancellationPolicy) doc.font("Helvetica").text(`Conditions d'annulation : ${e.cancellationPolicy}`, left, y + 12, { width });
    } else {
      doc.font("Helvetica").text(
        `Le client et l'établissement attestent que les prestations prévues par le devis ${r.quote.quoteNumber} ont été réalisées et réglées pour un montant de ${money(r.totalPriceCfa)}.`,
        left,
        y,
        { width }
      );
      const signature = doc.y + 50;
      doc.text("Pour le client", left, signature).text("Pour l'établissement", left + 255, signature);
      doc.text("Nom, date et signature", left, signature + 16).text("Nom, date et cachet", left + 255, signature + 16);
    }

    if (type === "PRO_FORMA") {
      doc.font("Helvetica").text(`À régler avant le ${day(invoice.dueDate)}. Acompte de 30 % à la commande : ${money(r.depositPriceCfa)}.`, left, y + 12, { width });
    }
    doc.end();
    return { fileName: `${invoice.invoiceNumber}.pdf`, content: await done };
  }
}
