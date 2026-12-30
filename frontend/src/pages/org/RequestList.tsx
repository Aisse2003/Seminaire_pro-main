import { Link } from "react-router-dom";
import { Badge, Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { date, period, plural } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { EventRequest } from "../../lib/types";

export function RequestList() {
  const session = useSession();
  const q = useApi<EventRequest[]>("/event-requests");
  const newButton = can(session, "requestCreate") && <Link className="btn primary" to="/organisation/demandes/nouvelle">Demander un devis</Link>;
  return (
    <>
      <PageHead title="Demandes de devis">{newButton}</PageHead>
      <Load q={q}>
        {(list) => list.length === 0 ? <Empty title="Aucune demande envoyée"><p>Décrivez votre événement une fois : tous les établissements choisis reçoivent la même demande.</p>{newButton}</Empty> : (
          <table className="stack">
            <thead><tr><th>Événement</th><th>Dates</th><th>Participants</th><th>Réponses</th><th>Répondre avant le</th><th>Statut</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id}>
                <td>{can(session, "requestDetail") ? <Link to={`/organisation/demandes/${r.id}${r.status === "DRAFT" ? "/modifier" : ""}`}>{r.title}</Link> : <strong>{r.title}</strong>}<small>{r.referenceNumber}, {r.preferredCity}</small></td>
                <td>{period(r.startDate, r.endDate)}</td>
                <td>{plural(r.participantCount, "personne")}</td>
                <td data-label="Réponses">{r.quotes.length} sur {r.targets?.length ?? 0}</td>
                <td data-label="Répondre avant le">{date(r.responseDeadline)}</td>
                <td><Badge kind="request" status={r.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Load>
    </>
  );
}
