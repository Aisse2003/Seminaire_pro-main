import type { Layout, Money } from "./types";

export const num = (v: Money | null | undefined) => Number(v ?? 0);
export const fcfa = (v: Money | null | undefined) => `${Math.round(num(v)).toLocaleString("fr-FR")} FCFA`;
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export function period(start: string, end: string) {
  return date(start) === date(end) ? `le ${date(start)}` : `du ${date(start)} au ${date(end)}`;
}
export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("fr-FR")} ${n > 1 ? many : one}`;

/** Valeur attendue par <input type="datetime-local"> */
export function toLocalInput(d: Date | string) {
  const x = new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function inDays(days: number, hour = 9) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export const LAYOUTS: Record<Layout, string> = {
  THEATRE: "Théâtre",
  CLASSROOM: "Salle de classe",
  U_SHAPE: "En U",
  BOARDROOM: "Conseil",
  BANQUET: "Banquet",
  COCKTAIL: "Cocktail",
};
/** Libellé au milieu d'une phrase : « théâtre », mais « en U » */
export const layoutInText = (l: Layout) => LAYOUTS[l].charAt(0).toLowerCase() + LAYOUTS[l].slice(1);
export const HOTEL_TYPES: Record<string, string> = {
  HOTEL: "Hôtel",
  RESIDENCE_HOTELIERE: "Résidence hôtelière",
  AUBERGE_PROFESSIONNELLE: "Auberge professionnelle",
  CENTRE_CONFERENCE: "Centre de conférence",
  SALLE_INDEPENDANTE: "Salle indépendante",
  ESPACE_EVENEMENTIEL: "Espace événementiel",
};
export const EVENT_TYPES = [
  "Séminaire", "Atelier", "Formation", "Conférence", "Réunion", "Assemblée générale",
  "Retraite professionnelle", "Forum", "Lancement ou présentation",
];
export const ORG_ROLES: Record<string, string> = {
  ORG_ADMIN: "Administrateur du compte",
  ORG_REQUESTER: "Demandeur",
  ORG_LOGISTICS: "Responsable logistique",
  ORG_FINANCE: "Responsable financier",
  ORG_APPROVER: "Approbateur",
  ORG_VIEWER: "Consultation",
};
export const HOTEL_ROLES: Record<string, string> = {
  HOTEL_ADMIN: "Administrateur de l'établissement",
  HOTEL_COMMERCIAL: "Responsable commercial",
  HOTEL_RESERVATION: "Responsable des réservations",
  HOTEL_FINANCE: "Responsable financier",
  HOTEL_RECEPTION: "Réception",
};
export const PLATFORM_ROLES: Record<string, string> = {
  SUPER_ADMIN: "Super administrateur",
  ADMIN_FUNCTIONAL: "Administrateur fonctionnel",
  PARTNER_MANAGER: "Gestionnaire des partenaires",
  FINANCIAL_MANAGER: "Gestionnaire financier",
  SUPPORT_AGENT: "Support",
  MODERATOR: "Modérateur",
};
export const ROLES: Record<string, string> = { ...ORG_ROLES, ...HOTEL_ROLES, ...PLATFORM_ROLES };
export const TIERS: Record<string, string> = { GRATUITE: "Gratuite", STANDARD: "Standard", PROFESSIONNELLE: "Professionnelle", PREMIUM: "Premium" };
export const PAYMENT_METHODS: Record<string, string> = {
  MOBILE_MONEY_WAVE: "Wave",
  MOBILE_MONEY_ORANGE: "Orange Money",
  MOBILE_MONEY_FREE: "Free Money",
  CREDIT_CARD: "Carte bancaire",
  BANK_TRANSFER: "Virement bancaire",
  CHECK: "Chèque",
  BILL_ON_ACCOUNT: "Paiement sur facture",
};

export type Tone = "wait" | "ok" | "info" | "off" | "bad";
export const STATUS: Record<string, [string, Tone]> = {
  "request.DRAFT": ["Brouillon", "off"],
  "request.SENT": ["Envoyée", "info"],
  "request.IN_PROGRESS": ["En cours", "info"],
  "request.EXPIRED": ["Expirée", "off"],
  "request.CLOSED": ["Clôturée", "off"],
  "quote.PENDING": ["À étudier", "wait"],
  "quote.ACCEPTED": ["Accepté", "ok"],
  "quote.REJECTED": ["Refusé", "bad"],
  "quote.EXPIRED": ["Expiré", "off"],
  "quote.SUPERSEDED": ["Non retenu", "off"],
  "reservation.DRAFT": ["Brouillon", "off"],
  "reservation.PENDING_INTERNAL_APPROVAL": ["En validation", "wait"],
  "reservation.OPTION_HELD": ["Option posée", "wait"],
  "reservation.CONFIRMED": ["Confirmée", "info"],
  "reservation.DEPOSIT_PAID": ["Acompte payé", "ok"],
  "reservation.FULLY_PAID": ["Payée", "ok"],
  "reservation.ACTIVITE_REALISEE": ["Réalisée", "ok"],
  "reservation.CANCELLED": ["Annulée", "bad"],
  "reservation.CLOTUREE": ["Clôturée", "off"],
  "payment.PENDING": ["En attente", "wait"],
  "payment.SUCCESS": ["Reçu", "ok"],
  "payment.FAILED": ["Échoué", "bad"],
  "payment.REFUNDED": ["Remboursé", "off"],
  "account.PENDING_VALIDATION": ["En attente de validation", "wait"],
  "account.ACTIVE": ["Actif", "ok"],
  "account.SUSPENDED": ["Suspendu", "bad"],
  "account.DEACTIVATED": ["Désactivé", "off"],
};

/** Centres des villes, pour la recherche sur la carte. */
export const CITIES: Record<string, [number, number]> = {
  Dakar: [14.6937, -17.4441],
  Diamniadio: [14.7206, -17.1847],
  Saly: [14.4437, -17.0069],
  Mbour: [14.4167, -16.9667],
  Somone: [14.4833, -17.0833],
  Thiès: [14.7910, -16.9359],
  "Saint-Louis": [16.0326, -16.4818],
  Kaolack: [14.1652, -16.0758],
  Tambacounda: [13.7707, -13.6673],
  Ziguinchor: [12.5833, -16.2719],
  "Cap Skirring": [12.3933, -16.7458],
};
