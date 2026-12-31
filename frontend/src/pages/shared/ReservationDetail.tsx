import type React from "react";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Badge, Facts, Field, Form, Load, Modal, PageHead, text, useToast } from "../../components/ui";
import { DownloadSimple } from "@phosphor-icons/react";
import { api, downloadFile, useApi, useRefresh } from "../../lib/api";
import { date, dateTime, fcfa, num, PAYMENT_METHODS, period } from "../../lib/format";
import { can, spaceOf } from "../../lib/permissions";
import type { Permission } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Payment, Reservation } from "../../lib/types";

/** Durée de vie d'une page de paiement, la même que dans l'API. */
const PAGE_MINUTES = 30;
const LEVELS = ["Logistique", "Finances", "Direction"];
const STEPS = ["Option posée", "Réservation confirmée", "Acompte payé", "Paiement complet"];
const RATINGS: [string, string][] = [
  ["ratingService", "Accueil et service"], ["ratingRoom", "Conformité de la salle"], ["ratingBedrooms", "Qualité des chambres"],
  ["ratingCatering", "Restauration"], ["ratingWifi", "Internet et équipements"], ["ratingValue", "Rapport qualité-prix"],
];
const SCORES: [string, string][] = [["5", "5, excellent"], ["4", "4, bien"], ["3", "3, correct"], ["2", "2, décevant"], ["1", "1, mauvais"]];

export default function ReservationDetail() {
  const { id } = useParams();
  const session = useSession();
  const space = spaceOf(session);
  const orgSide = space === "organisation";
  const refresh = useRefresh();
  const toast = useToast();
  const [modal, setModal] = useState<"" | "APPROVED" | "REJECTED" | "pay" | "cancel" | "review" | "change" | "refund">("");
  const q = useApi<Reservation>(`/reservations/${id}`);
  const close = () => setModal("");
  // Retour de la page de paiement : l'API relit le statut chez l'opérateur
  const [search, setSearch] = useSearchParams();
  const back = search.get("paiement");
  const checkPayments = async (refs: string[]) => {
    const all = await Promise.all(refs.map((x) => api<Payment>(`/payments/status/${encodeURIComponent(x)}`)));
    await refresh("/reservations", "/organizations/dashboard");
    return all;
  };
  const done = async (m: string) => { await refresh("/reservations", "/organizations/dashboard", "/establishments/dashboard"); close(); toast(m); };

  return (
    <Load q={q}>
      {(r) => {
        const approvals = [...(r.approvals ?? [])].sort((a, b) => a.level - b.level);
        // Même règle que le backend : 3 signatures dans l'ordre, ou une seule (niveau 3) si le circuit est désactivé
        const active = !!r.organization?.approvalProcessActive;
        const circuit = active || approvals.some((a) => a.level < 3);
        const level = active ? approvals.filter((a) => a.action === "APPROVED").length + 1 : 3;
        const waiting = ["OPTION_HELD", "PENDING_INTERNAL_APPROVAL"].includes(r.status);
        const expired = waiting && !!r.optionExpiresAt && new Date(r.optionExpiresAt) < new Date();
        const canApprove = orgSide && waiting && !expired && level <= 3 && can(session, `approveLevel${level}` as Permission);
        const total = num(r.totalPriceCfa);
        const paid = (r.payments ?? []).filter((p) => p.status === "SUCCESS").reduce((s, p) => s + num(p.amountCfa), 0);
        const left = Math.max(0, total - paid);
        const cancelled = r.status === "CANCELLED";
        const refunds = r.refunds ?? [];
        const awaited = refunds.filter((x) => x.byPlatform && !x.sentAt).reduce((s, x) => s + num(x.amountCfa), 0);
        const refunded = refunds.reduce((s, x) => s + num(x.amountCfa), 0) - awaited;
        const kept = refunds.reduce((s, x) => s + num(x.keptCfa), 0);
        const refundDue = r.refundDueCfa ?? 0;
        const settled = left === 0 || ["FULLY_PAID", "ACTIVITE_REALISEE", "CLOTUREE"].includes(r.status);
        const step = r.status === "CANCELLED" ? -1 : settled ? 3 : r.status === "DEPOSIT_PAID" ? 2 : r.status === "CONFIRMED" ? 1 : 0;
        const canPay = orgSide && !settled && ["CONFIRMED", "DEPOSIT_PAID"].includes(r.status) && can(session, "pay");
        const over = new Date(r.endDate) < new Date();
        const pending = (r.payments ?? []).filter((p) => p.status === "PENDING");
        const resumable = pending.find((p) => p.paymentUrl && Date.now() - new Date(p.createdAt).getTime() < PAGE_MINUTES * 60_000);
        const invoice = `/${space}/reservations/${r.id}/facture`;
        return (
          <>
            <PageHead title={(orgSide ? r.establishment?.name : r.organization?.legalName) ?? r.bookingNumber} sub={<>{r.bookingNumber}, {period(r.startDate, r.endDate)} <Badge kind="reservation" status={r.status} /></>}>
              {canPay && <button className="btn primary" onClick={() => setModal("pay")}>Payer</button>}
              {orgSide && over && !r.review && ["FULLY_PAID", "ACTIVITE_REALISEE", "CLOTUREE"].includes(r.status) && can(session, "review") && <button className="btn primary" onClick={() => setModal("review")}>Donner un avis</button>}
              {orgSide && !over && r.status !== "CANCELLED" && can(session, "messages") && r.eventRequest && <button className="btn" onClick={() => setModal("change")}>Demander une modification</button>}
              {["OPTION_HELD", "PENDING_INTERNAL_APPROVAL", "CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID"].includes(r.status) && !over && can(session, "reservationCancel") && <button className="btn danger" onClick={() => setModal("cancel")}>Annuler la réservation</button>}
            </PageHead>

            {back && orgSide && <PaymentReturn key={back} reference={back} check={checkPayments} onClose={() => setSearch({}, { replace: true })} />}
            {step >= 0 && <ol className="progress">{STEPS.map((s, i) => <li key={s} className={i <= step ? "done" : ""} aria-current={i === step ? "step" : undefined}>{s}</li>)}</ol>}
            {r.status === "CANCELLED" && <p className="notice bad">{r.cancelledReason ?? "Réservation annulée."}</p>}
            {waiting && r.optionExpiresAt && <p className="notice">{expired ? `Le délai de l'option est dépassé depuis le ${dateTime(r.optionExpiresAt)}. Posez une nouvelle option depuis la demande de devis.` : `La salle est bloquée jusqu'au ${dateTime(r.optionExpiresAt)}.`}</p>}

            <div className="cols">
              <div>
                <section className="block">
                  <div className="block-head"><h2>{circuit ? "Validation interne" : "Confirmation"}</h2></div>
                  <ol className="approvals">
                    {LEVELS.map((name, i) => {
                      if (!circuit && i < 2) return null;
                      const a = approvals.filter((x) => x.level === i + 1).pop();
                      return (
                        <li key={name}><strong>{circuit ? `${i + 1}. ${name}` : "Confirmation de la réservation"}</strong>
                          <span>{a ? `${a.action === "APPROVED" ? "Validé" : "Rejeté"} par ${a.approver?.firstName} ${a.approver?.lastName}, ${dateTime(a.createdAt)}` : <span className="muted">En attente</span>}</span>
                          {a?.comments && <span className="muted" style={{ width: "100%" }}>{a.comments}</span>}
                        </li>
                      );
                    })}
                  </ol>
                  {canApprove && (
                    <div className="actions" style={{ marginTop: "1rem" }}>
                      <button className="btn primary" onClick={() => setModal("APPROVED")}>{circuit ? `Valider (${LEVELS[level - 1].toLowerCase()})` : "Confirmer la réservation"}</button>
                      <button className="btn danger" onClick={() => setModal("REJECTED")}>Rejeter</button>
                    </div>
                  )}
                </section>

                <section className="block">
                  <h2>Paiements</h2>
                  <Facts items={[
                    ["Total", fcfa(total)],
                    ["Acompte demandé (30 %)", cancelled ? null : fcfa(r.depositPriceCfa)],
                    ["Déjà payé", fcfa(paid)],
                    ["Reste à payer", cancelled ? null : <strong>{fcfa(left)}</strong>],
                    ["Remboursé", refunded ? fcfa(refunded) : null],
                    ["Remboursement en cours", awaited ? fcfa(awaited) : null],
                    ["Conservé par l'établissement", kept ? fcfa(kept) : null],
                    ["À rembourser", refundDue ? <strong>{fcfa(refundDue)}</strong> : null],
                  ]} />
                  {refundDue > 0 && orgSide && <p className="notice" style={{ marginTop: "1rem" }}>L'établissement doit traiter ce remboursement{cancelled ? ", selon ses conditions d'annulation" : ""}. Vous serez prévenu dès qu'il l'aura enregistré.</p>}
                  {refunds.length > 0 && <ul className="approvals" style={{ marginTop: "1rem" }}>{refunds.map((x) => <li key={x.id}><strong>{dateTime(x.createdAt)}</strong><span>{[num(x.amountCfa) > 0 && `${fcfa(x.amountCfa)} ${!x.byPlatform ? "remboursés" : x.sentAt ? `remboursés par SeminairePro le ${date(x.sentAt)}, référence ${x.sentNote}` : "à envoyer par SeminairePro"}`, num(x.keptCfa) > 0 && `${fcfa(x.keptCfa)} conservés`].filter(Boolean).join(", ")}</span>{x.note && <span className="muted" style={{ width: "100%" }}>{x.note}</span>}</li>)}</ul>}
                  {!!r.payments?.length && (
                    <table className="stack" style={{ marginTop: "1.2rem" }}>
                      <thead><tr><th>Référence</th><th>Moyen</th><th>Statut</th><th className="right">Montant</th></tr></thead>
                      <tbody>{r.payments.map((p) => <tr key={p.id}><td>{p.transactionRef}<small>{dateTime(p.paidAt ?? p.createdAt)}</small></td><td>{PAYMENT_METHODS[p.method]}</td><td><Badge kind="payment" status={p.status} /></td><td className="right num">{fcfa(p.amountCfa)}</td></tr>)}</tbody>
                    </table>
                  )}
                  <div className="actions" style={{ marginTop: "1rem" }}>
                    {refundDue > 0 && !orgSide && can(session, "refund") && <button className="btn primary" onClick={() => setModal("refund")}>{r.refundByPlatform ? "Décider du remboursement" : "Enregistrer le remboursement"}</button>}
                    {canPay && resumable && <a className="btn quiet" href={resumable.paymentUrl!}>Reprendre le paiement</a>}
                    {pending.length > 0 && <button className="btn quiet" disabled={q.isFetching} onClick={() => (can(session, "pay") ? checkPayments(pending.map((p) => p.transactionRef)) : refresh("/reservations")).catch((e) => toast(e.message))}>{q.isFetching ? "Vérification…" : "Vérifier les paiements"}</button>}
                  </div>
                </section>

                {can(session, "invoice") && r.status !== "CANCELLED" && (
                  <section className="block">
                    <h2>Documents</h2>
                    <div className="actions" style={{ marginTop: "1rem" }}>
                      <Link className="btn quiet" to={invoice}>Facture pro forma</Link>
                      {settled && <Link className="btn quiet" to={`${invoice}?type=FACTURE_DEFINITIVE`}>Facture définitive</Link>}
                      {!waiting && <DocumentButton id={r.id} type="BON_DE_RESERVATION" label="Bon de réservation" />}
                      {paid > 0 && <DocumentButton id={r.id} type="RECU_PAIEMENT" label="Reçu de paiement" />}
                      {settled && over && <DocumentButton id={r.id} type="ATTESTATION_SERVICE_FAIT" label="Attestation de service fait" />}
                    </div>
                  </section>
                )}
              </div>

              <section className="block">
                <h2>Détails</h2>
                <Facts items={[
                  ["Événement", r.eventRequest?.title],
                  ["Demande", r.eventRequest && (orgSide || can(session, "requestReceived") ? <Link to={`/${space}/demandes/${r.eventRequest.id}`}>{r.eventRequest.referenceNumber}</Link> : r.eventRequest.referenceNumber)],
                  ["Devis", r.quote?.quoteNumber],
                  ["Salle", r.meetingRoom?.name],
                  ["Début", dateTime(r.startDate)],
                  ["Fin", dateTime(r.endDate)],
                  ["Participants", r.eventRequest?.participantCount],
                  ["Chambres", r.eventRequest?.bedroomCount],
                  ...(orgSide ? [["Adresse", `${r.establishment?.address}, ${r.establishment?.city}`], ["Téléphone", <a href={`tel:${r.establishment?.phone}`}>{r.establishment?.phone}</a>], ["Annulation", r.establishment?.cancellationPolicy]] as [string, React.ReactNode][] : []),
                ]} />
              </section>
            </div>

            {(modal === "APPROVED" || modal === "REJECTED") && (
              <Modal title={modal === "APPROVED" ? (circuit ? `Valider, niveau ${level} (${LEVELS[level - 1].toLowerCase()})` : "Confirmer la réservation") : "Rejeter la réservation"} onClose={close}>
                {modal === "REJECTED" && <p style={{ marginBottom: "1rem" }}>La réservation sera annulée et la salle libérée.</p>}
                {modal === "APPROVED" && level === 3 && <p style={{ marginBottom: "1rem" }}>Cette validation confirme la réservation auprès de l'établissement.</p>}
                <Form danger={modal === "REJECTED"} submit={modal === "REJECTED" ? "Rejeter la réservation" : circuit ? "Valider" : "Confirmer la réservation"} onSend={async (d) => {
                  await api("/reservations/approve", "POST", { reservationId: r.id, level, action: modal, comments: text(d, "comments") });
                  await done(modal === "APPROVED" ? "Validation enregistrée" : "Réservation rejetée");
                }}>
                  <Field name="comments" label={modal === "APPROVED" ? "Commentaire" : "Motif du rejet"} area required={modal === "REJECTED"} />
                </Form>
              </Modal>
            )}
            {modal === "cancel" && (
              <Modal title="Annuler la réservation" onClose={close}>
                <p style={{ marginBottom: "1rem" }}>Cette action est définitive et libère la salle. {r.establishment?.cancellationPolicy ? `Conditions : ${r.establishment.cancellationPolicy}` : "Des frais peuvent s'appliquer selon les conditions de l'établissement."}</p>
                {paid > 0 && <p style={{ marginBottom: "1rem" }}><strong>{fcfa(paid)} déjà payés.</strong> {orgSide ? "L'établissement traitera le remboursement." : "Vous devrez ensuite décider du remboursement."}</p>}
                <Form danger submit="Annuler la réservation" onSend={async (d) => { await api(`/reservations/${r.id}/cancel`, "POST", { reason: text(d, "reason") }); await done("Réservation annulée"); }}>
                  <Field name="reason" label="Motif" area required />
                </Form>
              </Modal>
            )}
            {modal === "change" && (
              <Modal title="Demander une modification" onClose={close}>
                <p style={{ marginBottom: "1rem" }}>Votre demande est envoyée à l'établissement dans la messagerie. La réservation ne change pas tant qu'il ne l'a pas acceptée.</p>
                <Form submit="Envoyer la demande" onSend={async (d) => {
                  await api(`/event-requests/${r.eventRequest!.id}/messages`, "POST", { content: `Demande de modification, réservation ${r.bookingNumber} :\n${text(d, "change")}`, establishmentId: r.establishment?.id });
                  await refresh("/event-requests");
                  close();
                  toast("Demande de modification envoyée");
                }}><Field name="change" label="Modification souhaitée" area required placeholder="Nouvelles dates, nombre de participants, disposition…" /></Form>
              </Modal>
            )}
            {modal === "refund" && (
              <Modal title={r.refundByPlatform ? "Décider du remboursement" : "Enregistrer le remboursement"} onClose={close}>
                <p style={{ marginBottom: "1rem" }}>{r.refundByPlatform ? "L'argent est chez SeminairePro, qui remboursera le client. Indiquez le montant à rendre." : "Faites d'abord le virement au client, puis enregistrez-le ici."} Reste à traiter : <strong>{fcfa(refundDue)}</strong>.</p>
                <Form submit="Enregistrer" onSend={async (d) => {
                  await api("/payments/refunds", "POST", { reservationId: r.id, amountCfa: Number(d.get("amountCfa")), keptCfa: Number(d.get("keptCfa") ?? 0), note: text(d, "note") });
                  await done("Remboursement enregistré");
                }}>
                  <Field name="amountCfa" label={r.refundByPlatform ? "Montant à rendre (FCFA)" : "Montant remboursé (FCFA)"} type="number" min={0} max={refundDue} defaultValue={refundDue} required wide />
                  {cancelled && <Field name="keptCfa" label="Montant conservé (FCFA)" type="number" min={0} max={refundDue} defaultValue={0} hint="Selon vos conditions d'annulation. Le client en voit le motif" wide />}
                  <Field name="note" label={r.refundByPlatform ? (cancelled ? "Motif du montant conservé, ou commentaire" : "Commentaire") : cancelled ? "Référence du virement, ou motif du montant conservé" : "Référence du virement"} area />
                </Form>
              </Modal>
            )}
            {modal === "pay" && <PayModal reservation={r} paid={paid} left={left} onClose={close} />}
            {modal === "review" && (
              <Modal title="Donner un avis" onClose={close}>
                <Form submit="Envoyer l'avis" onSend={async (d) => {
                  await api("/reviews", "POST", { reservationId: r.id, comment: text(d, "comment"), ...Object.fromEntries(RATINGS.map(([k]) => [k, Number(d.get(k))])) });
                  await done("Avis envoyé. Il sera publié après modération.");
                }}>
                  {RATINGS.map(([k, l]) => <Field key={k} name={k} label={l} required options={[["", "Choisir une note"], ...SCORES]} />)}
                  <Field name="comment" label="Commentaire" area />
                </Form>
              </Modal>
            )}
          </>
        );
      }}
    </Load>
  );
}

function DocumentButton({ id, type, label }: { id: string; type: string; label: string }) {
  const toast = useToast();
  return <button className="btn quiet" onClick={() => downloadFile(`/invoices/${id}/pdf?type=${type}`, `${label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, "-")}.pdf`).catch((e) => toast(e.message))}><DownloadSimple size={18} aria-hidden /> {label}</button>;
}

/** Bandeau affiché au retour de la page de paiement, jusqu'à la réponse de l'opérateur. */
function PaymentReturn({ reference, check, onClose }: { reference: string; check: (refs: string[]) => Promise<Payment[]>; onClose: () => void }) {
  const [status, setStatus] = useState("PENDING");
  const [tries, setTries] = useState(0);
  const waiting = status === "PENDING" && tries < 20;
  useEffect(() => {
    if (!waiting) return;
    let active = true;
    const timer = setTimeout(async () => {
      const [p] = await check([reference]).catch(() => []);
      if (!active) return;
      if (p) setStatus(p.status);
      setTries((n) => n + 1);
    }, tries ? 3000 : 0);
    return () => { active = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tries, waiting, reference]);
  const message = status === "SUCCESS" ? "Paiement reçu. Merci."
    : status === "FAILED" ? "Le paiement n'a pas abouti. Rien n'a été enregistré : vous pouvez réessayer."
    : waiting ? "Vérification de votre paiement…"
    : "Votre paiement n'est pas encore confirmé. Si vous l'avez validé, il apparaîtra ici dans quelques minutes.";
  return <div className={`notice ${status === "FAILED" ? "bad" : status === "SUCCESS" ? "ok" : ""}`} role="status">{message} {!waiting && <button className="btn quiet" onClick={onClose}>Fermer</button>}</div>;
}

function PayModal({ reservation: r, paid, left, onClose }: { reservation: Reservation; paid: number; left: number; onClose: () => void }) {
  const refresh = useRefresh();
  const [method, setMethod] = useState("MOBILE_MONEY_WAVE");
  const [payment, setPayment] = useState<Payment | null>(null);
  const online = method.startsWith("MOBILE_MONEY") || method === "CREDIT_CARD";
  const deposit = num(r.depositPriceCfa);

  if (payment)
    return (
      <Modal title="Paiement en attente" onClose={onClose}>
        <Facts items={[["Référence", payment.transactionRef], ["Montant", fcfa(payment.amountCfa)], ["Moyen", PAYMENT_METHODS[payment.method]]]} />
        <p style={{ margin: "1rem 0" }}>{online ? "Paiement simulé, sans opérateur : rien n'est débité. " : "Indiquez cette référence lors de votre règlement. "}Le statut passera à « Reçu » dès la confirmation du paiement.</p>
        <button className="btn primary" onClick={onClose}>Fermer</button>
      </Modal>
    );
  return (
    <Modal title="Payer" onClose={onClose}>
      <Form submit="Lancer le paiement" onSend={async (d) => {
        const res = await api<{ payment: Payment; paymentUrl: string | null }>("/payments/initiate", "POST", {
          reservationId: r.id, amountCfa: Number(d.get("amount")), method,
        });
        if (res.paymentUrl) return window.location.assign(res.paymentUrl);
        setPayment(res.payment);
        refresh("/reservations");
      }}>
        <Field name="amount" label="Montant" wide options={paid === 0
          ? [[String(deposit), `Acompte de 30 % : ${fcfa(deposit)}`], [String(left), `Totalité : ${fcfa(left)}`]]
          : [[String(left), `Solde : ${fcfa(left)}`]]} />
        <div className="field wide">
          <label htmlFor="method">Moyen de paiement</label>
          <select id="method" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(PAYMENT_METHODS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        {online && <p className="muted wide">Vous réglez sur la page sécurisée de DEXPAY, notre prestataire de paiement, puis vous revenez ici.</p>}
      </Form>
    </Modal>
  );
}
