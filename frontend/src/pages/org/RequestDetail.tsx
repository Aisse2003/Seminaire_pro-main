import type React from "react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { DownloadSimple, Printer } from "@phosphor-icons/react";
import { Attachment } from "../../components/Attachment";
import { Messages } from "../../components/Messages";
import { QuoteActions } from "../../components/QuoteActions";
import { Badge, Empty, Facts, Load, PageHead, Stars, useToast } from "../../components/ui";
import { api, ApiError, useApi } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, dateTime, fcfa, num, period, plural } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { EventRequest, Matrix, Reservation } from "../../lib/types";

export default function RequestDetail() {
  const { id } = useParams();
  const session = useSession();
  const toast = useToast();
  const [reminding, setReminding] = useState(false);
  const q = useApi<EventRequest>(`/event-requests/${id}`);

  async function remind() {
    setReminding(true);
    try {
      toast((await api<{ message: string }>(`/event-requests/${id}/remind`, "POST")).message);
    } catch (e) {
      toast((e as ApiError).message);
    }
    setReminding(false);
  }

  return (
    <Load q={q}>
      {(r) => {
        if (r.status === "DRAFT") return <Navigate to="modifier" replace />;
        const waiting = (r.targets ?? []).filter((t) => !t.declinedAt && !r.quotes.some((x) => x.establishmentId === t.establishmentId));
        return (
          <>
            <PageHead title={r.title} sub={<>{r.referenceNumber}, {period(r.startDate, r.endDate)} <Badge kind="request" status={r.status} /></>}>
              {waiting.length > 0 && r.status === "SENT" && can(session, "requestCreate") && <button className="btn no-print" onClick={remind} disabled={reminding}>Relancer {plural(waiting.length, "établissement")}</button>}
            </PageHead>
            {r.quotes.length > 0 ? <Comparison request={r} /> : (
              <Empty title="Pas encore de devis">
                <p>Les établissements ont jusqu'au {dateTime(r.responseDeadline)} pour répondre. La comparaison s'affichera ici.</p>
                <button className="btn quiet" onClick={() => q.refetch()}>Actualiser</button>
              </Empty>
            )}
            <div className="cols no-print" style={{ marginTop: "2.6rem" }}>
              <div>{can(session, "messages") ? <Messages requestId={r.id} hotels={(r.targets ?? []).flatMap((t) => t.establishment ?? [])} /> : <p className="muted">La messagerie est réservée aux demandeurs et à la logistique.</p>}</div>
              <section className="block">
                <h2>Votre demande</h2>
                <Facts items={[
                  ["Type", r.eventType],
                  ["Début", dateTime(r.startDate)],
                  ["Fin", dateTime(r.endDate)],
                  ["Participants", r.participantCount],
                  ["Chambres", r.bedroomCount],
                  ["Ville", r.preferredCity],
                  ["Budget max.", r.budgetLimitCfa ? fcfa(r.budgetLimitCfa) : null],
                  ["Réponse avant", dateTime(r.responseDeadline)],
                  ["Pièce jointe", r.attachmentUrl && <Attachment url={r.attachmentUrl} label="Télécharger le document" />],
                  ["Besoins", r.specialRequests && <span style={{ whiteSpace: "pre-wrap" }}>{r.specialRequests}</span>],
                ]} />
                {r.targets?.filter((t) => t.declinedAt).map((t) => <p key={t.id} style={{ marginTop: "1rem" }}><strong>{t.establishment?.name} a décliné.</strong> {t.declineReason}</p>)}
                {waiting.length > 0 && <p style={{ marginTop: "1rem" }}><strong>En attente de réponse :</strong> {waiting.map((t) => t.establishment?.name).filter(Boolean).join(", ")}</p>}
              </section>
            </div>
          </>
        );
      }}
    </Load>
  );
}

function Comparison({ request }: { request: EventRequest }) {
  const q = useApi<Matrix>(`/event-requests/${request.id}/compare`, { method: "POST" });
  const reservations = useApi<Reservation[]>("/reservations");
  const reservedQuote = (number: string) => reservations.data?.some((r) => r.quote?.quoteNumber === number && r.status !== "CANCELLED");

  const exportCsv = (m: Matrix) => downloadCsv(`comparaison-${m.rfqReference}.csv`, [
    ["Devis", "Établissement", "Ville", "Étoiles", "Note", "Salle", "Chambres", "Restauration", "Remise", "Total", "Par participant", "Équipements inclus", "Délai de réponse (h)", "Conditions d'annulation", "Valable jusqu'au"],
    ...m.matrix.map((x) => [x.quoteNumber, x.hotelName, x.city, x.standingStars, x.averageRating ?? "", num(x.roomAmountCfa), num(x.bedroomAmountCfa), num(x.cateringAmountCfa), num(x.discountCfa), num(x.totalAmountCfa), x.costPerParticipantCfa, x.includedEquipments.join(", "), x.responseHours, x.cancellationPolicy ?? "", date(x.validUntil)]),
  ]);

  return (
    <Load q={q}>
      {(m) => {
        const list = [...m.matrix].sort((a, b) => num(a.totalAmountCfa) - num(b.totalAmountCfa));
        const budget = num(request.budgetLimitCfa);
        const row = (label: string, value: (x: (typeof list)[0]) => React.ReactNode, className?: string) => (
          <tr className={className}><th scope="row">{label}</th>{list.map((x) => <td key={x.quoteId} className="num">{value(x)}</td>)}</tr>
        );
        return (
          <section>
            <div className="block-head">
              <h2>{list.length > 1 ? `Comparer les ${list.length} offres` : "Offre reçue"}</h2>
              <div className="actions no-print">
                <button className="btn quiet" onClick={() => exportCsv(m)}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>
                <button className="btn quiet" onClick={() => window.print()}><Printer size={18} aria-hidden /> Imprimer ou PDF</button>
              </div>
            </div>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Comparaison des offres">
              <table className="compare">
                <thead><tr><th>Montants en FCFA</th>{list.map((x) => {
                  const hotelId = request.quotes.find((y) => y.id === x.quoteId)?.establishmentId;
                  return <th key={x.quoteId} scope="col"><Link to={`/etablissements/${hotelId}`}>{x.hotelName}</Link><br /><Stars n={x.standingStars} /> <span className="muted">{x.city}</span></th>;
                })}</tr></thead>
                <tbody>
                  {row("Salle", (x) => fcfa(x.roomAmountCfa))}
                  {row("Chambres", (x) => fcfa(x.bedroomAmountCfa))}
                  {row("Restauration", (x) => fcfa(x.cateringAmountCfa))}
                  {row("Remise", (x) => num(x.discountCfa) ? `- ${fcfa(x.discountCfa)}` : "Aucune")}
                  {row("Total", (x) => <>{fcfa(x.totalAmountCfa)}{list.length > 1 && x === list[0] && <span className="best">Offre la moins chère</span>}</>, "total")}
                  {row("Par participant", (x) => fcfa(x.costPerParticipantCfa))}
                  {budget > 0 && row("Par rapport au budget", (x) => { const gap = budget - num(x.totalAmountCfa); return gap >= 0 ? `${fcfa(gap)} en dessous` : `${fcfa(-gap)} au-dessus`; })}
                  {row("Note des clients", (x) => x.averageRating ? `${x.averageRating.toLocaleString("fr-FR")}/5` : "Pas encore d'avis")}
                  {row("Équipements inclus", (x) => <span style={{ whiteSpace: "normal" }}>{x.includedEquipments.join(", ") || "Non précisés"}</span>)}
                  {row("Délai de réponse", (x) => x.responseHours < 1 ? "Moins d'une heure" : x.responseHours < 48 ? plural(x.responseHours, "heure") : plural(Math.round(x.responseHours / 24), "jour"))}
                  {row("Annulation", (x) => <span style={{ whiteSpace: "normal" }}>{x.cancellationPolicy || "Non précisée"}</span>)}
                  {row("Valable jusqu'au", (x) => date(x.validUntil))}
                  {row("Statut", (x) => <Badge kind="quote" status={x.status} />)}
                  <tr><th scope="row">Conditions</th>{list.map((x) => <td key={x.quoteId} style={{ whiteSpace: "pre-wrap" }}>{request.quotes.find((y) => y.id === x.quoteId)?.notes || "Non précisées"}</td>)}</tr>
                  <tr className="no-print"><th scope="row">Décision</th>{list.map((x) => (
                    <td key={x.quoteId}><QuoteActions request={request} reserved={reservedQuote(x.quoteNumber)} quote={{ id: x.quoteId, status: x.status, validUntil: x.validUntil, totalAmountCfa: x.totalAmountCfa, hotelName: x.hotelName, establishmentId: request.quotes.find((y) => y.id === x.quoteId)?.establishmentId ?? "" }} /></td>
                  ))}</tr>
                </tbody>
              </table>
            </div>
          </section>
        );
      }}
    </Load>
  );
}
