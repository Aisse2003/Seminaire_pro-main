import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, useApi, useRefresh } from "../lib/api";
import { fcfa, plural, toLocalInput } from "../lib/format";
import { can } from "../lib/permissions";
import { useSession } from "../lib/session";
import type { EventRequest, Hotel, Reservation } from "../lib/types";
import { Field, Form, iso, Load, Modal, text, useToast } from "./ui";

interface QuoteRef { id: string; status: string; validUntil: string; totalAmountCfa: string | number; establishmentId: string; hotelName: string }

/** Accepter, refuser ou poser une option sur un devis, selon le rôle et le statut. */
export function QuoteActions({ quote, request, reserved }: { quote: QuoteRef; request: EventRequest; reserved?: boolean }) {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const [open, setOpen] = useState<"" | "accept" | "reject" | "hold">("");
  const expired = new Date(quote.validUntil) < new Date();
  const close = () => setOpen("");
  const done = async (message: string) => {
    await refresh("/event-requests", "/quotes", "/organizations/dashboard");
    toast(message);
    close();
  };
  const pending = quote.status === "PENDING" && !expired;
  const canHold = !reserved && !expired && ["PENDING", "ACCEPTED"].includes(quote.status) && can(session, "optionHold");
  if (reserved) return <span className="muted">Option déjà posée</span>;
  if (expired && ["PENDING", "ACCEPTED"].includes(quote.status)) return <span className="muted">Offre expirée</span>;

  return (
    <div className="actions">
      {canHold && <button className="btn primary" onClick={() => setOpen("hold")}>Poser une option</button>}
      {pending && can(session, "quoteDecide") && <>
        <button className="btn" onClick={() => setOpen("accept")}>Accepter</button>
        <button className="btn danger" onClick={() => setOpen("reject")}>Refuser</button>
      </>}

      {open === "accept" && (
        <Modal title="Accepter ce devis" onClose={close}>
          <p style={{ marginBottom: "1rem" }}>Vous retenez l'offre de {quote.hotelName} à {fcfa(quote.totalAmountCfa)}. Les autres devis de cette demande seront marqués « non retenus ».</p>
          <Form submit="Accepter le devis" onSend={async () => { await api(`/quotes/${quote.id}/accept`, "POST"); await done("Devis accepté"); }} />
        </Modal>
      )}
      {open === "reject" && (
        <Modal title="Refuser ce devis" onClose={close}>
          <Form danger submit="Refuser le devis" onSend={async (d) => { await api(`/quotes/${quote.id}/reject`, "POST", { notes: text(d, "notes") }); await done("Devis refusé"); }}>
            <Field name="notes" label="Motif" area hint={`Ajouté au devis et visible par ${quote.hotelName}`} />
          </Form>
        </Modal>
      )}
      {open === "hold" && <HoldModal quote={quote} request={request} onClose={close} />}
    </div>
  );
}

function HoldModal({ quote, request, onClose }: { quote: QuoteRef; request: EventRequest; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useRefresh();
  const toast = useToast();
  const hotel = useApi<Hotel>(`/establishments/${quote.establishmentId}`);
  return (
    <Modal title="Poser une option" onClose={onClose}>
      <Load q={hotel}>{(h) => (
        <>
          <p style={{ marginBottom: "1rem" }}>La salle est bloquée pour vous chez {h.name} pendant la durée choisie, le temps de valider en interne. Montant : <strong>{fcfa(quote.totalAmountCfa)}</strong>.</p>
          <Form submit="Poser l'option" onSend={async (d) => {
            const startDate = iso(d, "startDate"), endDate = iso(d, "endDate");
            if (endDate <= startDate) throw new Error("La fin doit être après le début.");
            const r = await api<Reservation>("/reservations/hold-option", "POST", {
              quoteId: quote.id, meetingRoomId: text(d, "meetingRoomId"), startDate, endDate, optionDurationHours: Number(d.get("hours")),
            });
            await refresh("/reservations", "/organizations/dashboard");
            toast("Option posée");
            navigate(`/organisation/reservations/${r.id}`);
          }}>
            <Field name="meetingRoomId" label="Salle" wide required={h.meetingRooms.length > 0} options={h.meetingRooms.length
              ? [["", "Choisir une salle"], ...h.meetingRooms.map((r): [string, string] => [r.id, `${r.name}, jusqu'à ${plural(Math.max(...r.layouts.map((l) => l.maxCapacity)), "place")}`])]
              : [["", "Sans salle"]]} />
            <Field name="startDate" label="Début" type="datetime-local" min={toLocalInput(request.startDate)} max={toLocalInput(request.endDate)} defaultValue={toLocalInput(request.startDate)} required />
            <Field name="endDate" label="Fin" type="datetime-local" min={toLocalInput(request.startDate)} max={toLocalInput(request.endDate)} defaultValue={toLocalInput(request.endDate)} hint="Le devis ne couvre que les dates de votre demande" required />
            <Field name="hours" label="Durée de l'option" options={[["24", "24 heures"], ["48", "48 heures"], ["72", "72 heures"]]} defaultValue="48" />
          </Form>
        </>
      )}</Load>
    </Modal>
  );
}
