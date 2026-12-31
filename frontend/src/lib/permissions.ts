import type { Session } from "./types";

// Reprend exactement les rôles autorisés dans src/routes/*.routes.ts du backend.
const ALL_ORG = ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "ORG_FINANCE", "ORG_APPROVER"];
const RULES = {
  orgDashboard: ALL_ORG,
  orgProfile: [...ALL_ORG, "ORG_VIEWER"],
  orgManage: ["ORG_ADMIN"],
  requestList: [...ALL_ORG, "ORG_VIEWER"],
  requestDetail: ALL_ORG,
  requestCreate: ["ORG_ADMIN", "ORG_REQUESTER"],
  messages: ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS", "HOTEL_ADMIN", "HOTEL_COMMERCIAL"],
  quoteReceived: ALL_ORG,
  quoteDecide: ["ORG_ADMIN", "ORG_APPROVER"],
  optionHold: ["ORG_ADMIN", "ORG_REQUESTER", "ORG_LOGISTICS"],
  reservationDetail: [...ALL_ORG, "HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION", "HOTEL_FINANCE"],
  reservationCancel: ["ORG_ADMIN", "ORG_REQUESTER", "ORG_APPROVER", "HOTEL_ADMIN", "HOTEL_RESERVATION"],
  approveLevel1: ["ORG_ADMIN", "ORG_LOGISTICS"],
  approveLevel2: ["ORG_ADMIN", "ORG_FINANCE"],
  approveLevel3: ["ORG_ADMIN", "ORG_APPROVER"],
  invoice: ["ORG_ADMIN", "ORG_FINANCE", "HOTEL_ADMIN", "HOTEL_FINANCE"],
  pay: ["ORG_ADMIN", "ORG_FINANCE"],
  refund: ["HOTEL_ADMIN", "HOTEL_FINANCE"],
  review: ["ORG_ADMIN", "ORG_REQUESTER"],
  hotelDashboard: ["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION", "HOTEL_FINANCE"],
  requestReceived: ["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION"],
  quoteCreate: ["HOTEL_ADMIN", "HOTEL_COMMERCIAL"],
  hotelManage: ["HOTEL_ADMIN"],
  calendar: ["HOTEL_ADMIN", "HOTEL_RESERVATION"],
  adminDashboard: ["SUPER_ADMIN", "FINANCIAL_MANAGER"],
  adminHotels: ["SUPER_ADMIN", "PARTNER_MANAGER"],
  adminAccounts: ["SUPER_ADMIN", "ADMIN_FUNCTIONAL", "PARTNER_MANAGER"],
  adminReservations: ["SUPER_ADMIN", "ADMIN_FUNCTIONAL", "FINANCIAL_MANAGER", "SUPPORT_AGENT"],
  adminAudit: ["SUPER_ADMIN"],
  adminReviews: ["SUPER_ADMIN", "MODERATOR"],
};
export type Permission = keyof typeof RULES;
export type Space = "admin" | "organisation" | "partenaire";

export function can(session: Session | null, permission: Permission) {
  if (!session) return false;
  return [session.globalRole, session.orgRole, session.hotelRole].some((r) => r && RULES[permission].includes(r));
}

export function spaceOf(session: Session | null): Space | null {
  if (!session) return null;
  if (session.globalRole !== "USER") return "admin";
  if (session.orgId) return "organisation";
  if (session.hotelId) return "partenaire";
  return null;
}

/** Première page accessible selon le rôle. */
export function homeOf(session: Session | null) {
  const space = spaceOf(session);
  if (space === "admin") {
    if (can(session, "adminDashboard")) return "/admin";
    if (can(session, "adminReviews")) return "/admin/avis";
    return can(session, "adminHotels") ? "/admin/etablissements" : "/admin/reservations";
  }
  if (space === "organisation") return can(session, "orgDashboard") ? "/organisation" : "/organisation/demandes";
  if (space === "partenaire") return can(session, "hotelDashboard") ? "/partenaire" : "/partenaire/reservations";
  return "/";
}
