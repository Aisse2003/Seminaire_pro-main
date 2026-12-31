import { DownloadSimple } from "@phosphor-icons/react";
import { Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, fcfa, num } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Payout, PayoutLine } from "../../lib/types";
import { PayoutLines } from "../admin/Payouts";

export interface HotelStats {
  occupancyRate: number;
  cancelledCount: number;
  averageRating: number | null;
  reviewCount: number;
  reviews: { id: string; ratingGlobal: number; comment?: string | null; createdAt: string }[];
  commissions: { id: string; ratePercentage: number; amountCfa: string; isPaidToPlatform: boolean; createdAt: string; reservation: { bookingNumber: string; totalPriceCfa: string; _count: { payments: number } } }[];
}
/** Payée en ligne : SeminairePro garde sa commission avant de vous reverser le reste. */
const commissionStatus = (c: HotelStats["commissions"][number]) => c.isPaidToPlatform ? "Réglée" : c.reservation._count.payments ? "Déduite du reversement" : "À régler";

function Received() {
  const q = useApi<{ readyCfa: number; laterCfa: number; lines: PayoutLine[]; history: Payout[] }>("/payments/payouts");
  return (
    <section className="block">
      <h2>Reversements de SeminairePro</h2>
      <Load q={q}>{(d) => (
        <>
          <p style={{ marginBottom: "1rem" }}>Les paiements en ligne de vos clients arrivent chez SeminairePro, qui vous en envoie votre part après l'événement.{d.readyCfa > 0 && <> <strong>{fcfa(d.readyCfa)} vont vous être envoyés.</strong></>}</p>
          {d.lines.length > 0 && <PayoutLines lines={d.lines} />}
          {d.history.length > 0 && (
            <table className="stack" style={{ marginTop: "1.2rem" }}>
              <thead><tr><th>Envoyé le</th><th>Réservations</th><th>Référence</th><th className="right">Montant</th></tr></thead>
              <tbody>{d.history.map((p) => <tr key={p.id}><td>{date(p.createdAt)}</td><td>{p.lines.map((l) => l.reservation.bookingNumber).join(", ")}</td><td>{p.note}</td><td className="right num">{fcfa(p.amountCfa)}</td></tr>)}</tbody>
            </table>
          )}
        </>
      )}</Load>
    </section>
  );
}

export default function Activity() {
  const session = useSession();
  const q = useApi<HotelStats>("/establishments/statistics");
  return (
    <>
      <PageHead title="Activité et commissions" />
      <Load q={q}>{(s) => {
        const due = s.commissions.filter((c) => !c.isPaidToPlatform && !c.reservation._count.payments).reduce((t, c) => t + num(c.amountCfa), 0);
        return (
          <>
            <div className="figures">
              <div><strong>{s.occupancyRate} %</strong><span>Occupation des salles, 30 prochains jours</span></div>
              <div><strong>{s.averageRating ? `${s.averageRating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5` : "Aucune"}</strong><span>Note moyenne ({s.reviewCount} avis)</span></div>
              <div><strong>{s.cancelledCount}</strong><span>Annulations</span></div>
              <div><strong>{fcfa(due)}</strong><span>Commissions à régler</span></div>
            </div>
            {can(session, "refund") && <Received />}
            <section className="block">
              <div className="block-head"><h2>Commissions SeminairePro</h2>{s.commissions.length > 0 && <button className="btn quiet" onClick={() => downloadCsv("commissions.csv", [["Réservation", "Date", "Montant réservation", "Taux %", "Commission", "Statut"], ...s.commissions.map((c) => [c.reservation.bookingNumber, date(c.createdAt), num(c.reservation.totalPriceCfa), c.ratePercentage, num(c.amountCfa), commissionStatus(c)])])}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>}</div>
              {s.commissions.length === 0 ? <Empty title="Aucune commission"><p>Une commission est calculée à chaque paiement reçu.</p></Empty> : (
                <table className="stack">
                  <thead><tr><th>Réservation</th><th>Date</th><th>Taux</th><th>Statut</th><th className="right">Commission</th></tr></thead>
                  <tbody>{s.commissions.map((c) => <tr key={c.id}><td><strong>{c.reservation.bookingNumber}</strong><small>{fcfa(c.reservation.totalPriceCfa)}</small></td><td>{date(c.createdAt)}</td><td data-label="Taux">{c.ratePercentage.toLocaleString("fr-FR")} %</td><td><span className={`badge ${c.isPaidToPlatform ? "ok" : "wait"}`}>{commissionStatus(c)}</span></td><td className="right num">{fcfa(c.amountCfa)}</td></tr>)}</tbody>
                </table>
              )}
            </section>
            <section className="block">
              <h2>Derniers avis</h2>
              {s.reviews.length === 0 ? <p className="muted">Aucun avis publié pour le moment.</p> : <ul className="map-list">{s.reviews.map((r) => <li key={r.id}><strong>{r.ratingGlobal.toLocaleString("fr-FR")}/5</strong> <span className="muted">{date(r.createdAt)}</span>{r.comment && <p>{r.comment}</p>}</li>)}</ul>}
            </section>
          </>
        );
      }}</Load>
    </>
  );
}
