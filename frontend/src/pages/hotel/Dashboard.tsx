import { Link } from "react-router-dom";
import { Badge, Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { fcfa, period, plural } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { HotelStats } from "./Activity";
import type { EventRequest, Hotel, Reservation } from "../../lib/types";

interface Stats { quotesCount: number; reservationsCount: number; pendingQuotes: number; totalRevenue: string | number }

export default function HotelDashboard() {
  const session = useSession();
  const hotel = useApi<Hotel>(`/establishments/${session?.hotelId}`);
  const stats = useApi<Stats>("/establishments/dashboard");
  const more = useApi<HotelStats>("/establishments/statistics");
  const received = useApi<EventRequest[]>("/event-requests/received", { enabled: can(session, "requestReceived") });
  const reservations = useApi<Reservation[]>("/reservations");
  const todo = received.data?.filter((r) => r.quotes.length === 0 && !r.targets?.[0]?.declinedAt && new Date(r.responseDeadline) > new Date()) ?? [];
  const next = (reservations.data ?? []).filter((r) => new Date(r.endDate) > new Date() && r.status !== "CANCELLED").sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, 5);
  const h = hotel.data;
  return (
    <>
      <PageHead title={h?.name ?? "Tableau de bord"} sub={h && `${h.address}, ${h.city}`} photo={h?.coverImageUrl || "/photos/salle-conseil.webp"} />
      {h?.status === "PENDING_VALIDATION" && <div className="notice"><p><strong>Votre dossier est en cours de vérification.</strong> Votre fiche sera publiée après validation. En attendant, préparez vos salles, vos chambres et vos forfaits.</p>{can(session, "hotelManage") && <Link className="btn quiet" to="/partenaire/offre">Compléter mon offre</Link>}</div>}
      {h?.status === "SUSPENDED" && <p className="notice bad">Votre fiche n'est pas publiée : l'équipe SeminairePro n'a pas validé votre établissement. Contactez-la pour en connaître la raison.</p>}
      <Load q={stats}>{(s) => (
        <div className="figures">
          {can(session, "requestReceived") && <Link to="/partenaire/demandes"><strong>{received.data ? todo.length : "…"}</strong><span>Demandes à traiter</span></Link>}
          <div><strong>{s.pendingQuotes}</strong><span>Devis en attente de réponse</span></div>
          <Link to="/partenaire/reservations"><strong>{s.reservationsCount}</strong><span>Réservations</span></Link>
          <Link to="/partenaire/activite"><strong>{more.data ? `${more.data.occupancyRate} %` : "…"}</strong><span>Occupation des salles, 30 jours</span></Link>
          <div><strong>{fcfa(s.totalRevenue)}</strong><span>Réservations payées ou avec acompte</span></div>
        </div>
      )}</Load>
      {todo.length > 0 && (
        <section className="block">
          <h2>À chiffrer</h2>
          <ul className="map-list">{todo.slice(0, 5).map((r) => <li key={r.id}><Link to={`/partenaire/demandes/${r.id}`}><strong>{r.title}</strong></Link><p className="muted">{r.organization?.legalName}, {plural(r.participantCount, "personne")}, {period(r.startDate, r.endDate)}</p></li>)}</ul>
        </section>
      )}
      <section className="block">
        <h2>Prochains événements</h2>
        <Load q={reservations}>{() => next.length === 0 ? <div style={{ marginTop: "1rem" }}><Empty title="Aucun événement à venir" /></div> : (
          <table className="stack"><thead><tr><th>Organisation</th><th>Dates</th><th>Salle</th><th>Statut</th></tr></thead>
            <tbody>{next.map((r) => <tr key={r.id}><td><Link to={`/partenaire/reservations/${r.id}`}>{r.organization?.legalName}</Link></td><td>{period(r.startDate, r.endDate)}</td><td>{r.meetingRoom?.name ?? "Sans salle"}</td><td><Badge kind="reservation" status={r.status} /></td></tr>)}</tbody></table>
        )}</Load>
      </section>
    </>
  );
}
