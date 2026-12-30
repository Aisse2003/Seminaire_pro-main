import { DownloadSimple } from "@phosphor-icons/react";
import { Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, fcfa, num } from "../../lib/format";

export interface HotelStats {
  occupancyRate: number;
  cancelledCount: number;
  averageRating: number | null;
  reviewCount: number;
  reviews: { id: string; ratingGlobal: number; comment?: string | null; createdAt: string }[];
  commissions: { id: string; ratePercentage: number; amountCfa: string; isPaidToPlatform: boolean; createdAt: string; reservation: { bookingNumber: string; totalPriceCfa: string } }[];
}

export default function Activity() {
  const q = useApi<HotelStats>("/establishments/statistics");
  return (
    <>
      <PageHead title="Activité et commissions" />
      <Load q={q}>{(s) => {
        const due = s.commissions.filter((c) => !c.isPaidToPlatform).reduce((t, c) => t + num(c.amountCfa), 0);
        return (
          <>
            <div className="figures">
              <div><strong>{s.occupancyRate} %</strong><span>Occupation des salles, 30 prochains jours</span></div>
              <div><strong>{s.averageRating ? `${s.averageRating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5` : "Aucune"}</strong><span>Note moyenne ({s.reviewCount} avis)</span></div>
              <div><strong>{s.cancelledCount}</strong><span>Annulations</span></div>
              <div><strong>{fcfa(due)}</strong><span>Commissions à régler</span></div>
            </div>
            <section className="block">
              <div className="block-head"><h2>Commissions SeminairePro</h2>{s.commissions.length > 0 && <button className="btn quiet" onClick={() => downloadCsv("commissions.csv", [["Réservation", "Date", "Montant réservation", "Taux %", "Commission", "Statut"], ...s.commissions.map((c) => [c.reservation.bookingNumber, date(c.createdAt), num(c.reservation.totalPriceCfa), c.ratePercentage, num(c.amountCfa), c.isPaidToPlatform ? "Réglée" : "À régler"])])}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>}</div>
              {s.commissions.length === 0 ? <Empty title="Aucune commission"><p>Une commission est calculée à chaque paiement reçu.</p></Empty> : (
                <table className="stack">
                  <thead><tr><th>Réservation</th><th>Date</th><th>Taux</th><th>Statut</th><th className="right">Commission</th></tr></thead>
                  <tbody>{s.commissions.map((c) => <tr key={c.id}><td><strong>{c.reservation.bookingNumber}</strong><small>{fcfa(c.reservation.totalPriceCfa)}</small></td><td>{date(c.createdAt)}</td><td data-label="Taux">{c.ratePercentage.toLocaleString("fr-FR")} %</td><td><span className={`badge ${c.isPaidToPlatform ? "ok" : "wait"}`}>{c.isPaidToPlatform ? "Réglée" : "À régler"}</span></td><td className="right num">{fcfa(c.amountCfa)}</td></tr>)}</tbody>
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
