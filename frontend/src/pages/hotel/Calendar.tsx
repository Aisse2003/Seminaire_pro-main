import { useState } from "react";
import { Link } from "react-router-dom";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { Field, Form, iso, Load, Modal, PageHead, text, useToast } from "../../components/ui";
import { api, ApiError, useApi, useRefresh } from "../../lib/api";
import { dateTime, inDays, toLocalInput } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { AvailabilityBlock, Hotel, Reservation } from "../../lib/types";

export default function Calendar() {
  const session = useSession();
  const toast = useToast();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [modal, setModal] = useState(false);
  const q = useApi<Reservation[]>("/reservations");
  const blocks = useApi<AvailabilityBlock[]>("/establishments/availability-blocks");
  const hotel = useApi<Hotel>(`/establishments/${session?.hotelId}`);
  const refresh = useRefresh();
  const closed = blocks.data?.filter((b) => b.isBlocked) ?? [];
  const roomName = (id?: string | null) => (id ? (hotel.data?.meetingRooms.find((r) => r.id === id)?.name ?? "Salle") : "Tout l'établissement");

  async function reopen(id: string) {
    try {
      await api(`/establishments/availability-blocks/${id}`, "DELETE");
      await refresh("/establishments/availability-blocks");
      toast("Dates rouvertes");
    } catch (e) {
      toast((e as ApiError).message);
    }
  }
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const first = new Date(month);
  first.setDate(1 - ((month.getDay() + 6) % 7)); // la semaine commence le lundi
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks = Math.ceil((last.getDate() + ((month.getDay() + 6) % 7)) / 7);
  const day = (i: number) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
  const today = new Date().toDateString();

  return (
    <>
      <PageHead title="Calendrier" sub="Réservations de vos salles et dates bloquées.">
        {can(session, "calendar") && <button className="btn primary" onClick={() => setModal(true)}>Bloquer des dates</button>}
      </PageHead>
      <div className="block-head">
        <h2>{month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase())}</h2>
        <div className="actions">
          <button className="btn quiet" onClick={() => move(-1)} aria-label="Mois précédent"><CaretLeft size={18} /></button>
          <button className="btn quiet" onClick={() => move(1)} aria-label="Mois suivant"><CaretRight size={18} /></button>
        </div>
      </div>
      <Load q={q}>{(all) => (
        <table className="cal">
          <thead><tr>{["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>{Array.from({ length: weeks }, (_, w) => (
            <tr key={w}>{Array.from({ length: 7 }, (_, i) => {
              const d = day(w * 7 + i), end = day(w * 7 + i + 1);
              const busy = all.filter((r) => r.status !== "CANCELLED" && new Date(r.startDate) < end && new Date(r.endDate) > d);
              return (
                <td key={i} className={`${d.getMonth() !== month.getMonth() ? "out" : ""} ${d.toDateString() === today ? "today" : ""}`}>
                  <span>{d.getDate()}</span>
                  {closed.filter((b) => new Date(b.startDate) < end && new Date(b.endDate) > d).map((b) => {
                    const label = `Bloqué : ${roomName(b.meetingRoomId)}${b.reason ? `, ${b.reason}` : ""}`;
                    return <span key={b.id} className="closed" title={label}>{label}</span>;
                  })}
                  {busy.map((r) => {
                    const label = `${r.meetingRoom?.name ?? "Sans salle"}, ${r.organization?.legalName}`;
                    const cls = `busy ${["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"].includes(r.status) ? "opt" : ""}`;
                    return can(session, "reservationDetail") ? <Link key={r.id} className={cls} title={label} aria-label={label} to={`/partenaire/reservations/${r.id}`}>{label}</Link> : <span key={r.id} className={cls} title={label}>{label}</span>;
                  })}
                </td>
              );
            })}</tr>
          ))}</tbody>
        </table>
      )}</Load>
      <p className="muted" style={{ marginTop: ".8rem" }}>Fond clair et contour pointillé : option en attente. Fond foncé : réservation confirmée. Fond gris : dates bloquées.</p>
      {closed.length > 0 && (
        <section className="block">
          <h2>Dates bloquées</h2>
          <table className="stack">
            <thead><tr><th>Salle</th><th>Période</th><th>Motif</th>{can(session, "calendar") && <th>Action</th>}</tr></thead>
            <tbody>{closed.map((b) => (
              <tr key={b.id}><td><strong>{roomName(b.meetingRoomId)}</strong></td><td>du {dateTime(b.startDate)} au {dateTime(b.endDate)}</td><td>{b.reason}</td>
                {can(session, "calendar") && <td><button className="btn quiet" onClick={() => reopen(b.id)}>Rouvrir</button></td>}</tr>
            ))}</tbody>
          </table>
        </section>
      )}

      {modal && (
        <Modal title="Bloquer des dates" onClose={() => setModal(false)}>
          <Load q={hotel}>{(h) => (
            <Form submit="Bloquer ces dates" onSend={async (d) => {
              const startDate = iso(d, "startDate"), endDate = iso(d, "endDate");
              if (endDate <= startDate) throw new Error("La fin doit être après le début.");
              await api("/establishments/availability-blocks", "POST", { meetingRoomId: text(d, "meetingRoomId"), startDate, endDate, reason: text(d, "reason"), isBlocked: true });
              await refresh("/establishments/availability-blocks");
              setModal(false);
              toast("Dates bloquées");
            }}>
              <Field name="meetingRoomId" label="Salle" wide options={[["", "Tout l'établissement"], ...h.meetingRooms.map((r): [string, string] => [r.id, r.name])]} />
              <Field name="startDate" label="Début" type="datetime-local" defaultValue={toLocalInput(inDays(1, 8))} required />
              <Field name="endDate" label="Fin" type="datetime-local" defaultValue={toLocalInput(inDays(1, 18))} required />
              <Field name="reason" label="Motif" placeholder="Réservation reçue par téléphone" wide />
            </Form>
          )}</Load>
        </Modal>
      )}
    </>
  );
}
