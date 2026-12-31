import { useState } from "react";
import { Empty, Facts, Field, Form, Load, Modal, PageHead, text, useToast } from "../../components/ui";
import { api, useApi, useRefresh } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, fcfa, num, PAYMENT_METHODS } from "../../lib/format";
import type { Payout, PayoutLine } from "../../lib/types";

interface HotelDue { id: string; name: string; city: string; phone: string; email: string; readyCfa: number; laterCfa: number; lines: PayoutLine[] }
interface RefundDue {
  id: string; amountCfa: string; note?: string | null; createdAt: string;
  reservation: { bookingNumber: string; establishment: { name: string }; organization: { legalName: string; users: { user: { firstName: string; lastName: string; phone: string; email: string } }[] }; payments: { transactionRef: string; method: string; amountCfa: string }[] };
}
interface Overview { hotels: HotelDue[]; refunds: RefundDue[]; history: (Payout & { establishment: { name: string } })[] }

const STATES = { READY: ["À reverser", "wait"], LATER: ["Après l'événement", "off"], WAITING: ["Remboursement à décider", "off"] } as const;

/** Détail par réservation, pour la plateforme comme pour l'établissement. */
export const PayoutLines = ({ lines }: { lines: PayoutLine[] }) => (
  <table className="stack">
    <thead><tr><th>Réservation</th><th>État</th><th>Calcul</th><th className="right">Reste à envoyer</th></tr></thead>
    <tbody>{lines.map((l) => {
      const removed = [["commission", l.commissionCfa], ["remboursés", l.refundedCfa], ["déjà envoyés", l.paidOutCfa]] as const;
      return (
        <tr key={l.reservationId}>
          <td><strong>{l.bookingNumber}</strong><small>Fin le {date(l.endDate)}</small></td>
          <td><span className={`badge ${STATES[l.state][1]}`}>{STATES[l.state][0]}</span></td>
          <td>{fcfa(l.receivedCfa)} reçus{l.state !== "WAITING" && removed.filter(([, n]) => n).map(([label, n]) => <small key={label}>− {fcfa(n)} {label}</small>)}</td>
          <td className="right num"><strong>{l.state === "WAITING" ? "À calculer" : fcfa(l.amountCfa)}</strong></td>
        </tr>
      );
    })}</tbody>
  </table>
);

export function Payouts() {
  const q = useApi<Overview>("/admin/payouts");
  const refresh = useRefresh();
  const toast = useToast();
  const [hotel, setHotel] = useState<HotelDue | null>(null);
  const [refund, setRefund] = useState<RefundDue | null>(null);
  const saved = async (message: string) => { await refresh("/admin"); toast(message); setHotel(null); setRefund(null); };
  return (
    <>
      <PageHead title="Reversements" sub="Les paiements en ligne arrivent sur votre compte DEXPAY. Envoyez leur part aux établissements et les remboursements aux clients, puis notez-le ici.">
        {!!q.data?.history.length && <button className="btn" onClick={() => downloadCsv("reversements.csv", [["Date", "Établissement", "Réservation", "Montant", "Référence"], ...q.data!.history.flatMap((p) => p.lines.map((l) => [date(p.createdAt), p.establishment.name, l.reservation.bookingNumber, num(l.amountCfa), p.note]))])}>Excel (CSV)</button>}
      </PageHead>
      <Load q={q}>{(d) => (
        <>
          <div className="figures">
            <div><strong>{fcfa(d.hotels.reduce((s, h) => s + Math.max(0, h.readyCfa), 0))}</strong><span>À reverser maintenant</span></div>
            <div><strong>{fcfa(d.refunds.reduce((s, r) => s + num(r.amountCfa), 0))}</strong><span>À rembourser aux clients</span></div>
            <div><strong>{fcfa(d.hotels.reduce((s, h) => s + h.laterCfa, 0))}</strong><span>À garder jusqu'aux événements</span></div>
          </div>

          {d.refunds.length > 0 && (
            <section className="block">
              <h2>À rembourser aux clients</h2>
              <table className="stack">
                <thead><tr><th>Client</th><th>Réservation</th><th className="right">Montant</th><th></th></tr></thead>
                <tbody>{d.refunds.map((r) => <tr key={r.id}><td><strong>{r.reservation.organization.legalName}</strong><small>Accepté le {date(r.createdAt)}</small></td><td>{r.reservation.bookingNumber}<small>{r.reservation.establishment.name}</small></td><td className="right num">{fcfa(r.amountCfa)}</td><td className="right"><button className="btn" onClick={() => setRefund(r)}>Noter l'envoi</button></td></tr>)}</tbody>
              </table>
            </section>
          )}

          {d.hotels.length === 0 ? <Empty title="Rien à reverser"><p>Un établissement apparaît ici dès qu'un client paie en ligne.</p></Empty> : d.hotels.map((h) => (
            <section className="block" key={h.id}>
              <div className="block-head"><h2>{h.name}</h2>{h.readyCfa > 0 && <button className="btn primary" onClick={() => setHotel(h)}>Noter l'envoi de {fcfa(h.readyCfa)}</button>}</div>
              {h.readyCfa < 0 && <p className="notice">{fcfa(-h.readyCfa)} reversés en trop après un remboursement. Ce montant sera déduit du prochain envoi.</p>}
              <PayoutLines lines={h.lines} />
            </section>
          ))}

          {d.history.length > 0 && (
            <section className="block">
              <h2>Reversements envoyés</h2>
              <table className="stack">
                <thead><tr><th>Date</th><th>Établissement</th><th>Référence</th><th className="right">Montant</th></tr></thead>
                <tbody>{d.history.map((p) => <tr key={p.id}><td>{date(p.createdAt)}</td><td><strong>{p.establishment.name}</strong><small>{p.lines.map((l) => l.reservation.bookingNumber).join(", ")}</small></td><td>{p.note}</td><td className="right num">{fcfa(p.amountCfa)}</td></tr>)}</tbody>
              </table>
            </section>
          )}
        </>
      )}</Load>
      {hotel && (
        <Modal title={`Reversement à ${hotel.name}`} onClose={() => setHotel(null)}>
          <p style={{ marginBottom: "1rem" }}>Envoyez d'abord <strong>{fcfa(hotel.readyCfa)}</strong>, puis notez-le ici. Confirmez par téléphone le numéro ou le compte qui reçoit l'argent.</p>
          <Facts items={[["Téléphone", hotel.phone], ["E-mail", hotel.email]]} />
          <Form submit="L'argent est envoyé" onSend={async (f) => { await api("/admin/payouts", "POST", { establishmentId: hotel.id, amountCfa: hotel.readyCfa, note: text(f, "note") }); await saved("Reversement enregistré"); }}>
            <Field name="note" label="Référence de l'envoi" hint="L'établissement la verra" required wide />
          </Form>
        </Modal>
      )}
      {refund && (
        <Modal title={`Remboursement de ${fcfa(refund.amountCfa)}`} onClose={() => setRefund(null)}>
          <p style={{ marginBottom: "1rem" }}>Rendez d'abord l'argent au client, puis notez-le ici.</p>
          <Facts items={[
            ["Client", refund.reservation.organization.legalName],
            ...refund.reservation.organization.users.map(({ user: u }) => ["Contact", `${u.firstName} ${u.lastName}, ${u.phone}, ${u.email}`] as [string, string]),
            ...refund.reservation.payments.map((p) => ["Paiement reçu", `${fcfa(p.amountCfa)}, ${PAYMENT_METHODS[p.method]}, ${p.transactionRef}`] as [string, string]),
          ]} />
          <Form submit="L'argent est rendu" onSend={async (f) => { await api(`/admin/refunds/${refund.id}/sent`, "POST", { note: text(f, "note") }); await saved("Remboursement enregistré"); }}>
            <Field name="note" label="Référence de l'envoi" hint="Le client la verra" required wide />
          </Form>
        </Modal>
      )}
    </>
  );
}
