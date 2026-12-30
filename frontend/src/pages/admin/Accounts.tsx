import { useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { Badge, Empty, Field, Form, Load, Modal, PageHead, text, useToast } from "../../components/ui";
import { api, ApiError, useApi, useRefresh } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, dateTime, fcfa, HOTEL_TYPES, num, period, PLATFORM_ROLES, STATUS, TIERS } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";

interface Org { id: string; legalName: string; city: string; status: string; createdAt: string; _count: { users: number; eventRequests: number; reservations: number } }
interface HotelAccount { id: string; name: string; type: string; city: string; status: string; subscriptionTier: string; createdAt: string; _count: { users: number; quotes: number; reservations: number } }
const NEXT: [string, string][] = [["ACTIVE", "Actif"], ["SUSPENDED", "Suspendu"], ["DEACTIVATED", "Fermé"]];

export function Accounts() {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const [tab, setTab] = useState<"hotels" | "organizations">("hotels");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<{ id: string; name: string; status: string } | null>(null);
  const q = useApi<{ organizations: Org[]; establishments: HotelAccount[] }>("/admin/accounts");
  const match = (s: string) => s.toLowerCase().includes(search.toLowerCase());

  async function setTier(id: string, tier: string) {
    try {
      await api(`/admin/hotels/${id}/subscription`, "PUT", { tier });
      await refresh("/admin/accounts");
      toast("Abonnement modifié");
    } catch (e) { toast((e as ApiError).message); }
  }

  return (
    <>
      <PageHead title="Comptes" />
      <Load q={q}>{(data) => {
        const hotels = data.establishments.filter((h) => match(`${h.name} ${h.city}`));
        const orgs = data.organizations.filter((o) => match(`${o.legalName} ${o.city}`));
        return (
          <section>
            <div className="block-head">
              <div className="switch" role="group" aria-label="Type de compte">
                <button aria-pressed={tab === "hotels"} onClick={() => setTab("hotels")}>Établissements ({data.establishments.length})</button>
                <button aria-pressed={tab === "organizations"} onClick={() => setTab("organizations")}>Organisations ({data.organizations.length})</button>
              </div>
              <div className="field"><input type="search" aria-label="Rechercher par nom ou ville" placeholder="Nom ou ville" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
              <button className="btn quiet" onClick={() => tab === "hotels"
                ? downloadCsv("etablissements.csv", [["Nom", "Type", "Ville", "Statut", "Abonnement", "Devis", "Réservations", "Inscrit le"], ...hotels.map((h) => [h.name, HOTEL_TYPES[h.type], h.city, STATUS[`account.${h.status}`][0], TIERS[h.subscriptionTier], h._count.quotes, h._count.reservations, date(h.createdAt)])])
                : downloadCsv("organisations.csv", [["Raison sociale", "Ville", "Statut", "Utilisateurs", "Demandes", "Réservations", "Inscrite le"], ...orgs.map((o) => [o.legalName, o.city, STATUS[`account.${o.status}`][0], o._count.users, o._count.eventRequests, o._count.reservations, date(o.createdAt)])])}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>
            </div>
            {tab === "hotels" ? (
              <table className="stack">
                <thead><tr><th>Établissement</th><th>Statut</th><th>Abonnement</th><th>Devis</th><th>Réservations</th><th>Action</th></tr></thead>
                <tbody>{hotels.map((h) => (
                  <tr key={h.id}><td><strong>{h.name}</strong><small>{HOTEL_TYPES[h.type]}, {h.city}</small></td><td><Badge kind="account" status={h.status} /></td>
                    <td>{can(session, "adminDashboard") ? <select aria-label={`Abonnement de ${h.name}`} className="small-select" value={h.subscriptionTier} onChange={(e) => setTier(h.id, e.target.value)}>{Object.entries(TIERS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> : TIERS[h.subscriptionTier]}</td>
                    <td data-label="Devis">{h._count.quotes}</td><td data-label="Réservations">{h._count.reservations}</td>
                    <td>{h.status !== "PENDING_VALIDATION" && <button className="btn quiet" onClick={() => setTarget({ id: h.id, name: h.name, status: h.status })}>Changer le statut</button>}</td></tr>
                ))}</tbody>
              </table>
            ) : (
              <table className="stack">
                <thead><tr><th>Organisation</th><th>Statut</th><th>Utilisateurs</th><th>Demandes</th><th>Réservations</th><th>Action</th></tr></thead>
                <tbody>{orgs.map((o) => (
                  <tr key={o.id}><td><strong>{o.legalName}</strong><small>{o.city}, inscrite le {date(o.createdAt)}</small></td><td><Badge kind="account" status={o.status} /></td><td data-label="Utilisateurs">{o._count.users}</td><td data-label="Demandes">{o._count.eventRequests}</td><td data-label="Réservations">{o._count.reservations}</td>
                    <td><button className="btn quiet" onClick={() => setTarget({ id: o.id, name: o.legalName, status: o.status })}>Changer le statut</button></td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
        );
      }}</Load>
      {target && (
        <Modal title={target.name} onClose={() => setTarget(null)}>
          <p style={{ marginBottom: "1rem" }}>{tab === "hotels" ? "Suspendu : la fiche n'est plus publiée. Fermé : l'équipe ne peut plus se connecter." : "Suspendu ou fermé : l'équipe ne peut plus se connecter."}</p>
          <Form submit="Enregistrer le statut" onSend={async (d) => {
            await api(`/admin/${tab}/${target.id}/status`, "PUT", { status: d.get("status") });
            await refresh("/admin", "/establishments");
            setTarget(null);
            toast("Statut modifié");
          }}><Field name="status" label="Statut" options={NEXT} defaultValue={target.status} wide /></Form>
        </Modal>
      )}
    </>
  );
}

interface AdminReservation { id: string; bookingNumber: string; startDate: string; endDate: string; status: string; totalPriceCfa: string; organization: { legalName: string }; establishment: { name: string; city: string }; payments: { amountCfa: string }[] }
export function AdminReservations() {
  const q = useApi<AdminReservation[]>("/admin/reservations");
  const paid = (r: AdminReservation) => r.payments.reduce((s, p) => s + num(p.amountCfa), 0);
  return (
    <Load q={q}>{(list) => (
      <>
        <PageHead title="Réservations de la plateforme">{list.length > 0 && <button className="btn" onClick={() => downloadCsv("reservations.csv", [["Numéro", "Organisation", "Établissement", "Ville", "Début", "Fin", "Statut", "Montant", "Payé"], ...list.map((r) => [r.bookingNumber, r.organization.legalName, r.establishment.name, r.establishment.city, date(r.startDate), date(r.endDate), STATUS[`reservation.${r.status}`][0], num(r.totalPriceCfa), paid(r)])])}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>}</PageHead>
        {list.length === 0 ? <Empty title="Aucune réservation" /> : (
          <section><table className="stack">
            <thead><tr><th>Réservation</th><th>Établissement</th><th>Dates</th><th>Statut</th><th className="right">Montant</th><th className="right">Payé</th></tr></thead>
            <tbody>{list.map((r) => <tr key={r.id}><td><strong>{r.organization.legalName}</strong><small>{r.bookingNumber}</small></td><td>{r.establishment.name}<small>{r.establishment.city}</small></td><td>{period(r.startDate, r.endDate)}</td><td><Badge kind="reservation" status={r.status} /></td><td className="right num">{fcfa(r.totalPriceCfa)}</td><td className="right num" data-label="Payé">{fcfa(paid(r))}</td></tr>)}</tbody>
          </table></section>
        )}
      </>
    )}</Load>
  );
}

interface TeamMember { id: string; email: string; firstName: string; lastName: string; globalRole: string; lastLoginAt?: string | null }
export function PlatformTeam() {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const q = useApi<TeamMember[]>("/admin/team");
  const [modal, setModal] = useState<"" | "add" | TeamMember>("");
  const save = async (email: unknown, globalRole: unknown, message: string) => {
    await api("/admin/team", "PUT", { email, globalRole });
    await refresh("/admin/team");
    setModal("");
    toast(message);
  };
  return (
    <>
      <PageHead title="Équipe SeminairePro"><button className="btn primary" onClick={() => setModal("add")}>Attribuer un rôle</button></PageHead>
      <Load q={q}>{(list) => (
        <section><table className="stack">
          <thead><tr><th>Nom</th><th>Rôle</th><th>Dernière connexion</th><th>Action</th></tr></thead>
          <tbody>{list.map((m) => <tr key={m.id}><td><strong>{m.firstName} {m.lastName}</strong><small>{m.email}</small></td><td>{PLATFORM_ROLES[m.globalRole]}</td><td>{m.lastLoginAt ? dateTime(m.lastLoginAt) : "Jamais"}</td><td>{m.id !== session?.userId && <button className="btn danger" onClick={() => setModal(m)}>Retirer le rôle</button>}</td></tr>)}</tbody>
        </table></section>
      )}</Load>
      {modal === "add" && (
        <Modal title="Attribuer un rôle" onClose={() => setModal("")}>
          <Form submit="Attribuer le rôle" onSend={(d) => save(text(d, "email"), d.get("globalRole"), "Rôle attribué")}>
            <Field name="email" label="E-mail du compte" type="email" hint="La personne doit déjà avoir un compte sur la plateforme" wide required />
            <Field name="globalRole" label="Rôle" options={Object.entries(PLATFORM_ROLES)} defaultValue="PARTNER_MANAGER" wide />
          </Form>
        </Modal>
      )}
      {typeof modal === "object" && (
        <Modal title={`Retirer le rôle de ${modal.firstName} ${modal.lastName}`} onClose={() => setModal("")}>
          <p style={{ marginBottom: "1rem" }}>Cette personne perdra l'accès à l'administration à sa prochaine connexion.</p>
          <Form danger submit="Retirer le rôle" onSend={() => save(modal.email, "USER", "Rôle retiré")} />
        </Modal>
      )}
    </>
  );
}
