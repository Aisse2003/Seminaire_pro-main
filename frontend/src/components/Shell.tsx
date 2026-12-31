import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, List, SignOut } from "@phosphor-icons/react";
import { can, homeOf, spaceOf } from "../lib/permissions";
import type { Permission, Space } from "../lib/permissions";
import { ROLES, plural } from "../lib/format";
import { useApi } from "../lib/api";
import { clearSession, useSession } from "../lib/session";
import { useSelection } from "../lib/selection";

export function Logo({ to = "/" }: { to?: string }) {
  return (
    <Link to={to} className="logo">
      <img src="/favicon.svg" alt="" width="30" height="30" />
      SeminairePro
    </Link>
  );
}

/* ---------- Portail public ---------- */
export function PublicShell() {
  const session = useSession();
  const selection = useSelection();
  const { pathname } = useLocation();
  const canRequest = !session || can(session, "requestCreate");
  return (
    <>
      <a className="skip" href="#contenu">Aller au contenu</a>
      <header className="site-head">
        <Logo />
        <nav aria-label="Navigation principale">
          <NavLink to="/etablissements">Établissements</NavLink>
          {!session && <NavLink to="/inscription/etablissement" className="hide-small">Référencer mon établissement</NavLink>}
          {session ? (
            <Link className="btn primary" to={homeOf(session)}>Mon espace</Link>
          ) : (
            <>
              <NavLink to="/connexion">Se connecter</NavLink>
              <Link className="btn primary hide-small" to="/inscription">Créer un compte</Link>
            </>
          )}
        </nav>
      </header>
      <main id="contenu"><Outlet /></main>
      {selection.length > 0 && canRequest && pathname.startsWith("/etablissements") && (
        <div className="basket">
          <span>{plural(selection.length, "établissement sélectionné", "établissements sélectionnés")}</span>
          <Link className="btn mango" to="/organisation/demandes/nouvelle">Demander un devis</Link>
        </div>
      )}
      <footer className="site-foot">
        <Logo />
        <p>Trouvez et réservez le cadre idéal pour vos événements professionnels.</p>
        <nav aria-label="Pied de page">
          <Link to="/etablissements">Établissements</Link>
          <Link to="/inscription/organisation">Compte organisation</Link>
          <Link to="/inscription/etablissement">Compte établissement</Link>
          <Link to="/conditions">Conditions générales</Link>
          <Link to="/confidentialite">Confidentialité</Link>
        </nav>
      </footer>
    </>
  );
}

/* ---------- Espaces connectés ---------- */
const MENUS: Record<Space, { title: string; links: [string, string, Permission | Permission[]][] }> = {
  organisation: {
    title: "Espace organisation",
    links: [
      ["/organisation", "Tableau de bord", "orgDashboard"],
      ["/organisation/demandes", "Demandes de devis", "requestList"],
      ["/organisation/devis", "Devis reçus", "quoteReceived"],
      ["/organisation/reservations", "Réservations", "orgProfile"],
      ["/organisation/depenses", "Dépenses", "orgProfile"],
      ["/organisation/compte", "Organisation et équipe", "orgProfile"],
    ],
  },
  partenaire: {
    title: "Espace établissement",
    links: [
      ["/partenaire", "Tableau de bord", "hotelDashboard"],
      ["/partenaire/demandes", "Demandes reçues", "requestReceived"],
      ["/partenaire/reservations", "Réservations", []],
      ["/partenaire/calendrier", "Calendrier", []],
      ["/partenaire/activite", "Activité et commissions", "hotelDashboard"],
      ["/partenaire/offre", "Offre et tarifs", "hotelManage"],
      ["/partenaire/fiche", "Fiche établissement", "hotelManage"],
      ["/partenaire/equipe", "Équipe", "hotelManage"],
    ],
  },
  admin: {
    title: "Administration",
    links: [
      ["/admin", "Tableau de bord", "adminDashboard"],
      ["/admin/etablissements", "Établissements à valider", "adminHotels"],
      ["/admin/comptes", "Comptes", "adminAccounts"],
      ["/admin/reservations", "Réservations", "adminReservations"],
      ["/admin/avis", "Avis à modérer", "adminReviews"],
      ["/admin/reversements", "Reversements", "adminDashboard"],
      ["/admin/commissions", "Commissions", "adminDashboard"],
      ["/admin/equipe", "Équipe SeminairePro", "adminAudit"],
      ["/admin/journal", "Journal d'activité", "adminAudit"],
    ],
  },
};

export function AppShell({ space }: { space: Space }) {
  const session = useSession();
  const location = useLocation();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const notifications = useApi<{ isRead: boolean }[]>("/notifications", { enabled: !!session });
  const unread = notifications.data?.filter((n) => !n.isRead).length ?? 0;

  // Déconnexion automatique après 30 minutes sans activité
  useEffect(() => {
    if (!session) return;
    // L'heure est partagée entre les onglets : travailler dans l'un garde les autres connectés
    const KEY = "seminairepro.activite";
    let last = 0;
    const active = () => {
      if (Date.now() - last < 5_000) return;
      last = Date.now();
      try { localStorage.setItem(KEY, String(last)); } catch { /* stockage indisponible : l'onglet compte seul */ }
    };
    const check = () => {
      let shared = 0;
      try { shared = Number(localStorage.getItem(KEY)) || 0; } catch { /* idem */ }
      if (Date.now() - Math.max(last, shared) < 30 * 60_000) return;
      clearSession(true);
      client.clear();
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    active();
    events.forEach((e) => window.addEventListener(e, active, { passive: true }));
    const timer = window.setInterval(check, 30_000);
    return () => { clearInterval(timer); events.forEach((e) => window.removeEventListener(e, active)); };
  }, [session, client]);

  if (!session) return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  if (spaceOf(session) !== space) return <Navigate to={homeOf(session)} replace />;

  const menu = MENUS[space];
  const role = space === "admin" ? session.globalRole : (session.orgRole ?? session.hotelRole ?? "");
  return (
    <div className="app">
      <a className="skip" href="#contenu">Aller au contenu</a>
      <aside className="side">
        <div className="side-top">
          <Logo />
          <button className="icon-btn menu-btn" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)} aria-label="Menu"><List size={24} /></button>
        </div>
        <div id="menu" className={`side-menu ${open ? "open" : ""}`} onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
          <nav aria-label={menu.title}>
            {menu.links
              .filter(([, , p]) => (Array.isArray(p) ? true : can(session, p)))
              .map(([to, label]) => <NavLink key={to} to={to} end={to === `/${space}`}>{label}</NavLink>)}
            {space === "organisation" && <NavLink to="/etablissements">Rechercher un établissement</NavLink>}
          </nav>
          <div className="side-user">
            <NavLink to={`/${space}/notifications`}><Bell size={18} aria-hidden /> Notifications{unread > 0 && <span className="count" aria-label={`${unread} non lues`}>{unread}</span>}</NavLink>
            <p><strong>{session.firstName} {session.lastName}</strong>{ROLES[role] ?? role}</p>
            <button onClick={() => { clearSession(); client.clear(); }}><SignOut size={18} aria-hidden /> Se déconnecter</button>
          </div>
        </div>
      </aside>
      <main id="contenu" className="app-main"><Outlet /></main>
    </div>
  );
}

/** Affiche la page seulement si le rôle y a droit. */
export function Guard({ need, children }: { need: Permission; children: ReactNode }) {
  const session = useSession();
  if (can(session, need)) return <>{children}</>;
  return (
    <div className="notice">
      <p>Votre rôle ne donne pas accès à cette page. Demandez l'accès à l'administrateur de votre compte.</p>
      <Link className="btn quiet" to={homeOf(session)}>Retour à mon espace</Link>
    </div>
  );
}
