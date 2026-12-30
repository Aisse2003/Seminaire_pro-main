import { Link, useParams, useSearchParams } from "react-router-dom";
import { DownloadSimple, Printer } from "@phosphor-icons/react";
import { Logo } from "../../components/Shell";
import { Load, PageHead, useToast } from "../../components/ui";
import { downloadFile, useApi } from "../../lib/api";
import { date, fcfa, num, period } from "../../lib/format";
import type { Invoice, Reservation } from "../../lib/types";

/** Facture à l'écran, imprimable et téléchargeable en PDF. */
export default function InvoicePage() {
  const { id } = useParams();
  const toast = useToast();
  const type = useSearchParams()[0].get("type") === "FACTURE_DEFINITIVE" ? "FACTURE_DEFINITIVE" : "PRO_FORMA";
  const invoice = useApi<Invoice>(`/invoices/${id}?type=${type}`);
  const reservation = useApi<Reservation>(`/reservations/${id}`);
  return (
    <div className="invoice">
      <Load q={invoice}>{(f) => <Load q={reservation}>{(r) => (
        <>
          <div className="actions no-print" style={{ marginBottom: "2rem" }}>
            <button className="btn primary" onClick={() => downloadFile(`/invoices/${id}/pdf?type=${type}`, `${f.invoiceNumber}.pdf`).catch((e) => toast(e.message))}><DownloadSimple size={18} aria-hidden /> Télécharger le PDF</button>
            <button className="btn quiet" onClick={() => window.print()}><Printer size={18} aria-hidden /> Imprimer</button>
            <Link className="btn quiet" to=".." relative="path">Retour à la réservation</Link>
          </div>
          <Logo />
          <div style={{ height: "1.5rem" }} />
          <PageHead title={type === "PRO_FORMA" ? "Facture pro forma" : "Facture définitive"} sub={`${f.invoiceNumber}, émise le ${date(f.issuedAt)}`} />
          <div className="parties">
            <div><h2>Établissement</h2><p>{r.establishment?.name}<br />{r.establishment?.address}, {r.establishment?.city}<br />{r.establishment?.phone}{r.establishment?.ninea && <><br />NINEA {r.establishment.ninea}</>}</p></div>
            <div><h2>Client</h2><p>{r.organization?.legalName}<br />{r.organization?.address}, {r.organization?.city}{r.organization?.ninea && <><br />NINEA {r.organization.ninea}</>}</p></div>
          </div>
          <p>{r.eventRequest?.title}, {period(r.startDate, r.endDate)}. Réservation {r.bookingNumber}, devis {r.quote?.quoteNumber}.</p>
          <table>
            <thead><tr><th>Prestation</th><th className="right">Montant TTC</th></tr></thead>
            <tbody>
              <tr><td>Location de salle{r.meetingRoom ? ` (${r.meetingRoom.name})` : ""}</td><td className="right num">{fcfa(r.quote?.roomAmountCfa)}</td></tr>
              {num(r.quote?.bedroomAmountCfa) > 0 && <tr><td>Hébergement</td><td className="right num">{fcfa(r.quote?.bedroomAmountCfa)}</td></tr>}
              {num(r.quote?.cateringAmountCfa) > 0 && <tr><td>Restauration</td><td className="right num">{fcfa(r.quote?.cateringAmountCfa)}</td></tr>}
              {num(r.quote?.discountCfa) > 0 && <tr><td>Remise</td><td className="right num">- {fcfa(r.quote?.discountCfa)}</td></tr>}
              <tr><td>Montant hors taxes</td><td className="right num">{fcfa(f.amountHtCfa)}</td></tr>
              <tr><td>TVA 18 %</td><td className="right num">{fcfa(f.vatAmountCfa)}</td></tr>
              <tr><td><strong>Total TTC</strong></td><td className="right num"><strong>{fcfa(f.amountTtcCfa)}</strong></td></tr>
            </tbody>
          </table>
          {type === "PRO_FORMA" && <p>À régler avant le {date(f.dueDate)}. Acompte de 30 % à la commande : {fcfa(r.depositPriceCfa)}.</p>}
        </>
      )}</Load>}</Load>
    </div>
  );
}
