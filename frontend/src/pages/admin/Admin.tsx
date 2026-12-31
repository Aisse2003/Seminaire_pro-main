import { useState } from "react";
import { Empty, Facts, Form, Load, Modal, PageHead, useToast } from "../../components/ui";
import { api, ApiError, useApi, useRefresh } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, dateTime, fcfa, num, HOTEL_TYPES, ROLES } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Hotel } from "../../lib/types";
import { Link } from "react-router-dom";

interface Stats { totalOrganizations: number; totalActiveHotels: number; activeReservations: number; totalTransactionVolumeCfa: string; totalPlatformCommissionsCfa: string }
export function AdminDashboard() {
  const session = useSession();
  const canValidate = can(session, "adminHotels");
  const q = useApi<Stats>("/admin/dashboard");
  const pending = useApi<Hotel[]>("/admin/pending-hotels", { enabled: canValidate });
  return (
    <>
      <PageHead title="Tableau de bord" sub="L'activité de la plateforme en un coup d'œil." photo="/photos/goree.webp" />
      {!!pending.data?.length && <div className="notice"><p><strong>{pending.data.length} établissement{pending.data.length > 1 ? "s attendent" : " attend"} votre validation.</strong></p><Link className="btn quiet" to="/admin/etablissements">Examiner</Link></div>}
      <Load q={q}>{(s) => (
        <>
          <div className="figures">
            <div><strong>{fcfa(s.totalTransactionVolumeCfa)}</strong><span>Paiements reçus</span></div>
            <div><strong>{fcfa(s.totalPlatformCommissionsCfa)}</strong><span>Commissions</span></div>
          </div>
          <div className="figures" style={{ borderTop: 0 }}>
            <div><strong>{s.activeReservations}</strong><span>Réservations confirmées ou payées</span></div>
            <div><strong>{s.totalActiveHotels}</strong><span>Établissements publiés</span></div>
            <div><strong>{s.totalOrganizations}</strong><span>Organisations actives</span></div>
          </div>
        </>
      )}</Load>
    </>
  );
}

type PendingHotel = Hotel & { users: { user: { email: string; firstName: string; lastName: string; phone: string } }[] };
export function PendingHotels() {
  const q = useApi<PendingHotel[]>("/admin/pending-hotels");
  const refresh = useRefresh();
  const toast = useToast();
  const [choice, setChoice] = useState<{ hotel: PendingHotel; approve: boolean } | null>(null);
  return (
    <>
      <PageHead title="Établissements à valider" sub="Vérifiez le NINEA, le registre de commerce et les coordonnées avant de publier une fiche." />
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Tout est à jour"><p>Aucun dossier en attente.</p></Empty> : (
        <ul>{list.map((h) => {
          const contact = h.users[0]?.user;
          return (
            <li key={h.id} className="block" style={{ marginTop: 0, paddingBottom: "2rem" }}>
              <div className="block-head"><h2>{h.name}</h2><div className="actions"><button className="btn primary" onClick={() => setChoice({ hotel: h, approve: true })}>Valider</button><button className="btn danger" onClick={() => setChoice({ hotel: h, approve: false })}>Rejeter</button></div></div>
              <p style={{ maxWidth: "75ch", marginBottom: ".6rem" }}>{h.description}</p>
              <Facts items={[
                ["Type", `${HOTEL_TYPES[h.type]}, ${h.standingStars} étoiles`], ["Adresse", `${h.address}, ${h.city}, ${h.region}`],
                ["NINEA", h.ninea ?? <span className="badge bad">Non fourni</span>], ["Registre de commerce", h.rccm ?? <span className="badge bad">Non fourni</span>],
                ["Contact", contact && <>{contact.firstName} {contact.lastName}, <a href={`mailto:${contact.email}`}>{contact.email}</a>, {contact.phone}</>], ["Inscrit le", date(h.createdAt)],
              ]} />
            </li>
          );
        })}</ul>
      )}</Load>
      {choice && (
        <Modal title={`${choice.approve ? "Valider" : "Rejeter"} ${choice.hotel.name}`} onClose={() => setChoice(null)}>
          <p style={{ marginBottom: "1rem" }}>{choice.approve ? "La fiche sera publiée et l'établissement pourra recevoir des demandes de devis." : "Le compte sera suspendu et la fiche ne sera pas publiée."}</p>
          <Form danger={!choice.approve} submit={choice.approve ? "Valider l'établissement" : "Rejeter l'établissement"} onSend={async () => {
            await api(`/admin/hotels/${choice.hotel.id}/validate`, "POST", { approve: choice.approve });
            await refresh("/admin", "/establishments");
            toast(choice.approve ? "Établissement validé" : "Établissement rejeté");
            setChoice(null);
          }} />
        </Modal>
      )}
    </>
  );
}

interface Commission { id: string; ratePercentage: number; amountCfa: string; isPaidToPlatform: boolean; createdAt: string; establishment: { name: string; city: string }; reservation: { bookingNumber: string; totalPriceCfa: string; _count: { payments: number } } }
/** Payée en ligne, l'argent est déjà chez vous : la commission est gardée au moment du reversement. */
const commissionStatus = (c: Commission) => c.isPaidToPlatform ? "Encaissée" : c.reservation._count.payments ? "Gardée au reversement" : "À encaisser";
export function Commissions() {
  const q = useApi<Commission[]>("/admin/commissions");
  return (
    <>
      <PageHead title="Commissions" sub="Calculées à chaque paiement reçu, selon la formule d'abonnement de l'établissement.">{!!q.data?.length && <button className="btn" onClick={() => downloadCsv("commissions.csv", [["Établissement", "Réservation", "Date", "Taux %", "Commission", "Statut"], ...q.data!.map((c) => [c.establishment.name, c.reservation.bookingNumber, date(c.createdAt), c.ratePercentage, num(c.amountCfa), commissionStatus(c)])])}>Excel (CSV)</button>}</PageHead>
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Aucune commission"><p>La première apparaîtra au premier paiement reçu.</p></Empty> : (
        <table className="stack">
          <thead><tr><th>Établissement</th><th>Réservation</th><th>Date</th><th>Taux</th><th>Statut</th><th className="right">Commission</th></tr></thead>
          <tbody>{list.map((c) => <tr key={c.id}><td><strong>{c.establishment.name}</strong><small>{c.establishment.city}</small></td><td>{c.reservation.bookingNumber}<small>{fcfa(c.reservation.totalPriceCfa)}</small></td><td>{date(c.createdAt)}</td><td data-label="Taux">{c.ratePercentage.toLocaleString("fr-FR")} %</td><td><span className={`badge ${c.isPaidToPlatform ? "ok" : "wait"}`}>{commissionStatus(c)}</span></td><td className="right num">{fcfa(c.amountCfa)}</td></tr>)}</tbody>
        </table>
      )}</Load>
    </>
  );
}

const ACTIONS: Record<string, string> = {
  CREATE_RFQ: "Demande de devis envoyée", SEND_RFQ_REMINDER: "Relance envoyée", CREATE_QUOTE: "Devis envoyé", ACCEPT_QUOTE: "Devis accepté", REJECT_QUOTE: "Devis refusé",
  HOLD_OPTION: "Option posée", CANCEL_RESERVATION: "Réservation annulée", GENERATE_INVOICE: "Facture générée", INITIATE_PAYMENT: "Paiement lancé", SUBMIT_REVIEW: "Avis déposé", MODERATE_REVIEW: "Avis modéré", CHANGE_ACCOUNT_STATUS: "Statut de compte modifié", CHANGE_SUBSCRIPTION: "Abonnement modifié", CHANGE_PLATFORM_ROLE: "Rôle modifié", AUTO_REMINDER: "Relance automatique", EVENT_REMINDER: "Rappel avant événement", VALIDATE_HOTEL: "Établissement examiné",
  RECORD_REFUND: "Remboursement décidé", REFUND_SENT: "Remboursement envoyé", RECORD_PAYOUT: "Reversement envoyé",
  RESERVATION_APPROVAL_L1: "Validation logistique", RESERVATION_APPROVAL_L2: "Validation finances", RESERVATION_APPROVAL_L3: "Validation direction",
};
interface Log { id: string; action: string; entity: string; payloadAfter?: string | null; createdAt: string; user?: { email: string; firstName: string; lastName: string; globalRole: string } | null }
export function AuditLogs() {
  const [limit, setLimit] = useState(50);
  const q = useApi<Log[]>(`/admin/audit-logs?limit=${limit}`);
  return (
    <>
      <PageHead title="Journal d'activité" />
      <Load q={q}>{(list) => (
        <>
          <table className="stack">
            <thead><tr><th>Date</th><th>Action</th><th>Auteur</th><th>Détail</th></tr></thead>
            <tbody>{list.map((l) => <tr key={l.id}><td className="num">{dateTime(l.createdAt)}</td><td><strong>{ACTIONS[l.action] ?? l.action}</strong></td><td>{l.user ? <>{l.user.firstName} {l.user.lastName}<small>{l.user.globalRole === "USER" ? l.user.email : ROLES[l.user.globalRole]}</small></> : <span className="muted">Non enregistré</span>}</td><td style={{ overflowWrap: "anywhere" }}><small>{l.payloadAfter}</small></td></tr>)}</tbody>
          </table>
          {list.length === limit && <button className="btn quiet" style={{ marginTop: "1rem" }} onClick={() => setLimit(limit + 50)}>Afficher plus</button>}
        </>
      )}</Load>
    </>
  );
}

interface PendingReview {
  id: string; ratingGlobal: number; comment?: string | null; createdAt: string;
  ratingService: number; ratingRoom: number; ratingBedrooms: number; ratingCatering: number; ratingWifi: number; ratingValue: number;
  establishment: { id: string; name: string; city: string };
  reservation: { bookingNumber: string; organization: { legalName: string } };
  user: { firstName: string; lastName: string };
}
export function PendingReviews() {
  const q = useApi<PendingReview[]>("/reviews/pending");
  const refresh = useRefresh();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  async function decide(id: string, approve: boolean) {
    setBusy(id);
    try {
      await api(`/reviews/${id}/moderate`, "PUT", { approve });
      await refresh("/reviews", "/establishments");
      toast(approve ? "Avis publié" : "Avis écarté");
    } catch (e) { toast((e as ApiError).message); }
    setBusy("");
  }
  return (
    <>
      <PageHead title="Avis à modérer" sub="Un avis publié apparaît sur la fiche de l'établissement. Un avis écarté reste invisible." />
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Tout est à jour"><p>Aucun avis en attente.</p></Empty> : (
        <ul className="map-list">{list.map((r) => (
          <li key={r.id}>
            <div className="block-head"><h2>{r.establishment.name}, {r.ratingGlobal.toLocaleString("fr-FR")}/5</h2>
              <div className="actions"><button className="btn primary" disabled={busy === r.id} onClick={() => decide(r.id, true)}>Publier</button><button className="btn danger" disabled={busy === r.id} onClick={() => decide(r.id, false)}>Écarter</button></div></div>
            <p className="muted">{r.user.firstName} {r.user.lastName}, {r.reservation.organization.legalName}, réservation {r.reservation.bookingNumber}, {date(r.createdAt)}</p>
            {r.comment && <p style={{ margin: ".6rem 0", maxWidth: "75ch", whiteSpace: "pre-wrap" }}>{r.comment}</p>}
            <p className="tags"><span>Service {r.ratingService}</span><span>Salle {r.ratingRoom}</span><span>Chambres {r.ratingBedrooms}</span><span>Restauration {r.ratingCatering}</span><span>Internet {r.ratingWifi}</span><span>Qualité-prix {r.ratingValue}</span></p>
          </li>
        ))}</ul>
      )}</Load>
    </>
  );
}
