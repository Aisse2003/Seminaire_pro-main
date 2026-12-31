import { useEffect } from "react";
import type { ReactNode } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { AppShell, Guard, PublicShell } from "./components/Shell";
import { PageHead } from "./components/ui";
import type { Permission } from "./lib/permissions";
import Home from "./pages/public/Home";
import Search from "./pages/public/Search";
import HotelDetail from "./pages/public/HotelDetail";
import { ForgotPassword, Login, NewPassword, RegisterChoice, RegisterHotel, RegisterOrg } from "./pages/public/Auth";
import { Privacy, Terms } from "./pages/public/Legal";
import OrgDashboard from "./pages/org/Dashboard";
import { RequestList } from "./pages/org/RequestList";
import RequestNew from "./pages/org/RequestNew";
import RequestDetail from "./pages/org/RequestDetail";
import QuoteList from "./pages/org/QuoteList";
import Account from "./pages/org/Account";
import Report from "./pages/org/Report";
import Activity from "./pages/hotel/Activity";
import HotelTeam from "./pages/hotel/HotelTeam";
import { Accounts, AdminReservations, PlatformTeam } from "./pages/admin/Accounts";
import HotelDashboard from "./pages/hotel/Dashboard";
import { ReceivedDetail, ReceivedList } from "./pages/hotel/Received";
import Inventory from "./pages/hotel/Inventory";
import HotelProfile from "./pages/hotel/Profile";
import Calendar from "./pages/hotel/Calendar";
import { Payouts } from "./pages/admin/Payouts";
import { AdminDashboard, AuditLogs, Commissions, PendingHotels, PendingReviews } from "./pages/admin/Admin";
import { ReservationList } from "./pages/shared/ReservationList";
import ReservationDetail from "./pages/shared/ReservationDetail";
import InvoicePage from "./pages/shared/InvoicePage";
import Notifications from "./pages/shared/Notifications";

const guard = (need: Permission, page: ReactNode) => <Guard need={need}>{page}</Guard>;

function NotFound() {
  return (
    <div className="wrap narrow">
      <PageHead title="Page introuvable" sub="L'adresse est incorrecte ou la page a été déplacée." />
      <Link className="btn primary" to="/">Retour à l'accueil</Link>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <Routes>
      <Route element={<PublicShell />}>
        <Route index element={<Home />} />
        <Route path="etablissements" element={<Search />} />
        <Route path="etablissements/:id" element={<HotelDetail />} />
        <Route path="connexion" element={<Login />} />
        <Route path="mot-de-passe-oublie" element={<ForgotPassword />} />
        <Route path="nouveau-mot-de-passe" element={<NewPassword />} />
        <Route path="inscription" element={<RegisterChoice />} />
        <Route path="inscription/organisation" element={<RegisterOrg />} />
        <Route path="inscription/etablissement" element={<RegisterHotel />} />
        <Route path="conditions" element={<Terms />} />
        <Route path="confidentialite" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="organisation" element={<AppShell space="organisation" />}>
        <Route index element={guard("orgDashboard", <OrgDashboard />)} />
        <Route path="demandes" element={guard("requestList", <RequestList />)} />
        <Route path="demandes/nouvelle" element={guard("requestCreate", <RequestNew />)} />
        <Route path="demandes/:id" element={guard("requestDetail", <RequestDetail />)} />
        <Route path="demandes/:id/modifier" element={guard("requestCreate", <RequestNew />)} />
        <Route path="depenses" element={guard("orgProfile", <Report />)} />
        <Route path="devis" element={guard("quoteReceived", <QuoteList />)} />
        <Route path="reservations" element={<ReservationList />} />
        <Route path="reservations/:id" element={guard("reservationDetail", <ReservationDetail />)} />
        <Route path="reservations/:id/facture" element={guard("invoice", <InvoicePage />)} />
        <Route path="compte" element={guard("orgProfile", <Account />)} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="partenaire" element={<AppShell space="partenaire" />}>
        <Route index element={guard("hotelDashboard", <HotelDashboard />)} />
        <Route path="demandes" element={guard("requestReceived", <ReceivedList />)} />
        <Route path="demandes/:id" element={guard("requestReceived", <ReceivedDetail />)} />
        <Route path="reservations" element={<ReservationList />} />
        <Route path="reservations/:id" element={guard("reservationDetail", <ReservationDetail />)} />
        <Route path="reservations/:id/facture" element={guard("invoice", <InvoicePage />)} />
        <Route path="calendrier" element={<Calendar />} />
        <Route path="activite" element={guard("hotelDashboard", <Activity />)} />
        <Route path="equipe" element={guard("hotelManage", <HotelTeam />)} />
        <Route path="offre" element={guard("hotelManage", <Inventory />)} />
        <Route path="fiche" element={guard("hotelManage", <HotelProfile />)} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="admin" element={<AppShell space="admin" />}>
        <Route index element={guard("adminDashboard", <AdminDashboard />)} />
        <Route path="etablissements" element={guard("adminHotels", <PendingHotels />)} />
        <Route path="commissions" element={guard("adminDashboard", <Commissions />)} />
        <Route path="reversements" element={guard("adminDashboard", <Payouts />)} />
        <Route path="comptes" element={guard("adminAccounts", <Accounts />)} />
        <Route path="reservations" element={guard("adminReservations", <AdminReservations />)} />
        <Route path="equipe" element={guard("adminAudit", <PlatformTeam />)} />
        <Route path="avis" element={guard("adminReviews", <PendingReviews />)} />
        <Route path="journal" element={guard("adminAudit", <AuditLogs />)} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
