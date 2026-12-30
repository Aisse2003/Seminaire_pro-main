import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { dateTime, fcfa, period } from "../../lib/format";
import { can, spaceOf } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Reservation } from "../../lib/types";

const GROUPS: [string, string[]][] = [
  ["Toutes", []],
  ["Options", ["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"]],
  ["Confirmées", ["CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID"]],
  ["Terminées", ["ACTIVITE_REALISEE", "CLOTUREE"]],
  ["Annulées", ["CANCELLED"]],
];

export function ReservationList() {
  const session = useSession();
  const space = spaceOf(session);
  const hotelSide = space === "partenaire";
  const [group, setGroup] = useState(0);
  const q = useApi<Reservation[]>("/reservations");
  return (
    <>
      <PageHead title="Réservations" />
      <Load q={q}>{(all) => {
        const list = all.filter((r) => !group || GROUPS[group][1].includes(r.status));
        return (
          <>
            <div className="chips" role="group" aria-label="Filtrer par statut">{GROUPS.map(([label, s], i) => (
              <button key={label} aria-pressed={i === group} onClick={() => setGroup(i)}>{label} ({i ? all.filter((r) => s.includes(r.status)).length : all.length})</button>
            ))}</div>
            {list.length === 0 ? <Empty title="Aucune réservation ici"><p>{hotelSide ? "Une réservation apparaît dès qu'une organisation pose une option sur l'un de vos devis." : "Une réservation apparaît dès que vous posez une option sur un devis."}</p></Empty> : (
              <table className="stack">
                <thead><tr><th>{hotelSide ? "Organisation" : "Établissement"}</th><th>Dates</th><th>Salle</th><th>Statut</th><th className="right">Montant</th></tr></thead>
                <tbody>{list.map((r) => {
                  const name = hotelSide ? r.organization?.legalName : r.establishment?.name;
                  return (
                    <tr key={r.id}>
                      <td>{can(session, "reservationDetail") ? <Link to={`/${space}/reservations/${r.id}`}>{name}</Link> : <strong>{name}</strong>}<small>{r.bookingNumber}</small></td>
                      <td>{period(r.startDate, r.endDate)}</td>
                      <td>{r.meetingRoom?.name ?? "Sans salle"}</td>
                      <td><Badge kind="reservation" status={r.status} />{["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"].includes(r.status) && r.optionExpiresAt && <small>{new Date(r.optionExpiresAt) < new Date() ? "Délai dépassé" : `Jusqu'au ${dateTime(r.optionExpiresAt)}`}</small>}</td>
                      <td className="right num">{fcfa(r.totalPriceCfa)}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            )}
          </>
        );
      }}</Load>
    </>
  );
}
