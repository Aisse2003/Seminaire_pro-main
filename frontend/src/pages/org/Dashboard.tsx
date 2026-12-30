import { Link } from "react-router-dom";
import { Badge, Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { fcfa, period } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Quote, Reservation } from "../../lib/types";

interface Stats { totalRequests: number; totalReservations: number; pendingApprovals: number; recentReservations: Reservation[] }

export default function OrgDashboard() {
  const session = useSession();
  const stats = useApi<Stats>("/organizations/dashboard");
  const quotes = useApi<Quote[]>("/quotes/received");
  const reservations = useApi<Reservation[]>("/reservations");
  const toStudy = quotes.data?.filter((q) => q.status === "PENDING") ?? [];
  const options = reservations.data?.filter((r) => ["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"].includes(r.status)) ?? [];
  const toPay = reservations.data?.filter((r) => ["CONFIRMED", "DEPOSIT_PAID"].includes(r.status)) ?? [];

  return (
    <>
      <PageHead title={`Bonjour ${session?.firstName}`} sub="Voici où en sont vos événements." photo="/photos/reunion-equipe.webp">
        {can(session, "requestCreate") && <Link className="btn mango" to="/organisation/demandes/nouvelle">Demander un devis</Link>}
      </PageHead>
      <Load q={stats}>
        {(s) => (
          <>
            <div className="figures">
              <Link to="/organisation/demandes"><strong>{s.totalRequests}</strong><span>Demandes envoyées</span></Link>
              <Link to="/organisation/devis"><strong>{quotes.data ? toStudy.length : "…"}</strong><span>Devis à étudier</span></Link>
              <Link to="/organisation/reservations"><strong>{reservations.data ? options.length : "…"}</strong><span>Options à valider</span></Link>
              <Link to="/organisation/reservations"><strong>{reservations.data ? toPay.length : "…"}</strong><span>Paiements en attente</span></Link>
            </div>
            <section className="block">
              <div className="block-head"><h2>Dernières réservations</h2>{s.totalReservations > 5 && <Link to="/organisation/reservations">Voir les {s.totalReservations}</Link>}</div>
              {s.recentReservations.length === 0 ? (
                <Empty title="Aucune réservation pour l'instant">
                  <p>Choisissez des établissements, envoyez une demande de devis, puis posez une option sur l'offre retenue.</p>
                  <Link className="btn" to="/etablissements">Rechercher un établissement</Link>
                </Empty>
              ) : (
                <table className="stack">
                  <thead><tr><th>Réservation</th><th>Dates</th><th>Statut</th><th className="right">Montant</th></tr></thead>
                  <tbody>{s.recentReservations.map((r) => (
                    <tr key={r.id}><td><Link to={`/organisation/reservations/${r.id}`}>{r.establishment?.name}</Link><small>{r.bookingNumber}, {r.establishment?.city}</small></td><td>{period(r.startDate, r.endDate)}</td><td><Badge kind="reservation" status={r.status} /></td><td className="right num">{fcfa(r.totalPriceCfa)}</td></tr>
                  ))}</tbody>
                </table>
              )}
            </section>
          </>
        )}
      </Load>
    </>
  );
}
