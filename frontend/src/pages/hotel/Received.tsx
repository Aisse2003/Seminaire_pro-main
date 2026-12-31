import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Attachment } from "../../components/Attachment";
import { Messages } from "../../components/Messages";
import { Badge, Empty, Facts, Field, Form, Load, Modal, number, PageHead, text, useToast } from "../../components/ui";
import { api, useApi, useRefresh } from "../../lib/api";
import { date, dateTime, fcfa, inDays, period, plural, toLocalInput } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { EventRequest } from "../../lib/types";

const PATH = "/event-requests/received";

export function ReceivedList() {
  const q = useApi<EventRequest[]>(PATH);
  return (
    <>
      <PageHead title="Demandes reçues"><button className="btn quiet" onClick={() => q.refetch()}>Actualiser</button></PageHead>
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Aucune demande reçue"><p>Les organisations vous trouvent grâce à vos salles, vos capacités et vos tarifs. Une offre complète attire plus de demandes.</p></Empty> : (
        <table className="stack">
          <thead><tr><th>Événement</th><th>Organisation</th><th>Dates</th><th>Participants</th><th>Répondre avant le</th><th>Votre réponse</th></tr></thead>
          <tbody>{list.map((r) => {
            const late = new Date(r.responseDeadline) < new Date();
            return (
              <tr key={r.id}>
                <td><Link to={`/partenaire/demandes/${r.id}`}>{r.title}</Link><small>{r.referenceNumber}</small></td>
                <td>{r.organization?.legalName}</td><td>{period(r.startDate, r.endDate)}</td><td>{plural(r.participantCount, "personne")}</td>
                <td data-label="Répondre avant le">{date(r.responseDeadline)}</td>
                <td>{r.quotes[0] ? <Badge kind="quote" status={r.quotes[0].status} /> : r.targets?.[0]?.declinedAt ? <span className="badge off">Déclinée</span> : late ? <span className="badge off">Délai dépassé</span> : <span className="badge wait">À chiffrer</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}</Load>
    </>
  );
}

export function ReceivedDetail() {
  const { id } = useParams();
  const session = useSession();
  const q = useApi<EventRequest[]>(PATH);
  return (
    <Load q={q}>{(list) => {
      const r = list.find((x) => x.id === id);
      if (!r) return <Empty title="Demande introuvable"><p>Elle n'est pas adressée à votre établissement.</p><Link className="btn" to="/partenaire/demandes">Voir les demandes reçues</Link></Empty>;
      return (
        <>
          <PageHead title={r.title} sub={`${r.referenceNumber}, ${r.organization?.legalName}`}>{can(session, "quoteCreate") && r.quotes.length === 0 && !r.targets?.[0]?.declinedAt && <Decline id={r.id} />}</PageHead>
          {r.targets?.[0]?.declinedAt && r.quotes.length === 0 && <p className="notice">Vous avez décliné cette demande. Vous pouvez encore envoyer un devis si vous changez d'avis.</p>}
          <div className="cols">
            <div>
              {r.quotes.map((x) => (
                <section className="block" key={x.id}>
                  <div className="block-head"><h2>Devis {x.quoteNumber}</h2><Badge kind="quote" status={x.status} /></div>
                  <Facts items={[["Salle", fcfa(x.roomAmountCfa)], ["Chambres", fcfa(x.bedroomAmountCfa)], ["Restauration", fcfa(x.cateringAmountCfa)], ["Remise", fcfa(x.discountCfa)], ["Total", <strong>{fcfa(x.totalAmountCfa)}</strong>], ["Valable jusqu'au", date(x.validUntil)], ["Conditions", x.notes && <span style={{ whiteSpace: "pre-wrap" }}>{x.notes}</span>]]} />
                </section>
              ))}
              {can(session, "quoteCreate") && !r.quotes.some((x) => ["ACCEPTED", "SUPERSEDED"].includes(x.status)) && <QuoteForm key={r.quotes.length} request={r} variant={r.quotes.length > 0} />}
            </div>
            <section className="block">
              <h2>Le besoin</h2>
              <Facts items={[
                ["Type", r.eventType], ["Début", dateTime(r.startDate)], ["Fin", dateTime(r.endDate)], ["Participants", r.participantCount], ["Chambres", r.bedroomCount],
                ["Ville", r.preferredCity], ["Budget max.", r.budgetLimitCfa ? fcfa(r.budgetLimitCfa) : null], ["Réponse avant", dateTime(r.responseDeadline)],
                ["Besoins", r.specialRequests && <span style={{ whiteSpace: "pre-wrap" }}>{r.specialRequests}</span>],
                ["Pièce jointe", r.attachmentUrl && <Attachment url={r.attachmentUrl} label="Télécharger le document" />],
              ]} />
            </section>
          </div>
          {can(session, "messages") && <Messages requestId={r.id} />}
        </>
      );
    }}</Load>
  );
}

function Decline({ id }: { id: string }) {
  const refresh = useRefresh();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn danger" onClick={() => setOpen(true)}>Décliner la demande</button>
      {open && (
        <Modal title="Décliner la demande" onClose={() => setOpen(false)}>
          <Form danger submit="Décliner la demande" onSend={async (d) => {
            await api(`/event-requests/${id}/decline`, "POST", { reason: text(d, "reason") });
            await refresh(PATH);
            setOpen(false);
            toast("Demande déclinée");
          }}><Field name="reason" label="Motif" area hint="Transmis à l'organisation" /></Form>
        </Modal>
      )}
    </>
  );
}

function QuoteForm({ request, variant }: { request: EventRequest; variant: boolean }) {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const [open, setOpen] = useState(!variant);
  const [total, setTotal] = useState(0);
  if (!open) return <div className="block"><button className="btn" onClick={() => setOpen(true)}>Proposer une variante</button></div>;
  return (
    <section className="block">
      <h2 style={{ marginBottom: "1rem" }}>{variant ? "Proposer une variante" : "Établir le devis"}</h2>
      <div onInput={(e) => {
        const form = (e.target as HTMLElement).closest("form");
        if (!form) return;
        const d = new FormData(form);
        const n = (k: string) => number(d, k) ?? 0;
        setTotal(n("roomAmountCfa") + n("bedroomAmountCfa") + n("cateringAmountCfa") - n("discountCfa"));
      }}>
        <Form submit="Envoyer le devis" onSend={async (d) => {
          if (total <= 0) throw new Error("Le total du devis doit être supérieur à zéro.");
          await api("/quotes", "POST", {
            eventRequestId: request.id, establishmentId: session?.hotelId,
            roomAmountCfa: number(d, "roomAmountCfa") ?? 0, bedroomAmountCfa: number(d, "bedroomAmountCfa") ?? 0,
            cateringAmountCfa: number(d, "cateringAmountCfa") ?? 0, discountCfa: number(d, "discountCfa") ?? 0,
            validUntil: new Date(`${d.get("validUntil")}T23:59:00`).toISOString(), notes: text(d, "notes"),
          });
          toast("Devis envoyé");
          await refresh(PATH, "/establishments/dashboard");
        }}>
          <p className="muted">Montants toutes taxes comprises, en FCFA, pour l'ensemble de l'événement.</p>
          <Field name="roomAmountCfa" label="Salle" type="number" min={0} defaultValue={0} required />
          <Field name="bedroomAmountCfa" label={`Chambres (${request.bedroomCount} demandées)`} type="number" min={0} defaultValue={0} required />
          <Field name="cateringAmountCfa" label="Restauration" type="number" min={0} defaultValue={0} required />
          <Field name="discountCfa" label="Remise" type="number" min={0} defaultValue={0} required />
          <Field name="validUntil" label="Valable jusqu'au" type="date" min={toLocalInput(new Date()).slice(0, 10)} defaultValue={toLocalInput(inDays(15)).slice(0, 10)} required />
          <Field name="notes" label="Prestations incluses et conditions" area placeholder="Vidéoprojecteur et Wi-Fi inclus, acompte de 30 % à la commande" />
          <p aria-live="polite">Total : <strong className="price num">{fcfa(total)}</strong> {total > 0 && <span className="muted">soit {fcfa(total / request.participantCount)} par participant</span>}</p>
        </Form>
      </div>
    </section>
  );
}
