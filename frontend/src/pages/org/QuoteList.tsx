import { Link } from "react-router-dom";
import { Badge, Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { date, fcfa } from "../../lib/format";
import type { Quote } from "../../lib/types";

export default function QuoteList() {
  const q = useApi<Quote[]>("/quotes/received");
  return (
    <>
      <PageHead title="Devis reçus" sub="Ouvrez une demande pour comparer ses offres et choisir." />
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Aucun devis reçu"><p>Les réponses des établissements arriveront ici.</p><Link className="btn" to="/organisation/demandes">Voir mes demandes</Link></Empty> : (
        <table className="stack">
          <thead><tr><th>Établissement</th><th>Demande</th><th>Valable jusqu'au</th><th>Statut</th><th className="right">Total</th></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.id}>
              <td><strong>{x.establishment?.name}</strong><small>{x.quoteNumber}, {x.establishment?.city}</small></td>
              <td><Link to={`/organisation/demandes/${x.eventRequest?.id}`}>{x.eventRequest?.title}</Link><small>{x.eventRequest?.referenceNumber}</small></td>
              <td data-label="Valable jusqu'au">{date(x.validUntil)}</td>
              <td><Badge kind="quote" status={x.status} /></td>
              <td className="right num">{fcfa(x.totalAmountCfa)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}</Load>
    </>
  );
}
