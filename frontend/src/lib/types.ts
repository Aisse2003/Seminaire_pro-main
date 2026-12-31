// Types renvoyés par l'API. Les montants (Decimal) arrivent sous forme de texte : passer par num() ou fcfa().
export type Money = string | number;
export type Layout = "THEATRE" | "CLASSROOM" | "U_SHAPE" | "BOARDROOM" | "BANQUET" | "COCKTAIL";

export interface Session {
  token: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  globalRole: string;
  orgId?: string;
  orgRole?: string;
  hotelId?: string;
  hotelRole?: string;
}

export interface MeetingRoom {
  id: string;
  name: string;
  areaSqm: number;
  halfDayPriceCfa: Money;
  fullDayPriceCfa: Money;
  description?: string | null;
  photoUrls: string[];
  layouts: { id: string; layoutType: Layout; maxCapacity: number }[];
}
export interface Bedroom {
  id: string;
  roomType: string;
  stockQuantity: number;
  maxOccupancy: number;
  pricePerNightCfa: Money;
  description?: string | null;
}
export interface PriceItem {
  id: string;
  name: string;
  pricePerPersonCfa: Money;
  description?: string | null;
}
export interface Review {
  id: string;
  ratingGlobal: number;
  comment?: string | null;
  createdAt: string;
  user?: { firstName: string; lastName: string };
}
export interface Hotel {
  id: string;
  name: string;
  type: string;
  standingStars: number;
  description: string;
  address: string;
  city: string;
  region: string;
  latitude?: number | null;
  longitude?: number | null;
  phone: string;
  email: string;
  ninea?: string | null;
  rccm?: string | null;
  logoUrl?: string | null;
  coverImageUrl?: string | null;
  photoUrls: string[];
  certifications?: string | null;
  status: string;
  cancellationPolicy?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  createdAt: string;
  meetingRooms: MeetingRoom[];
  bedrooms: Bedroom[];
  packages: PriceItem[];
  cateringOptions?: PriceItem[];
  equipments?: { id: string; name: string; unitPriceCfa: Money; isIncluded: boolean }[];
  reviews: Review[];
}
export type MapHotel = Pick<
  Hotel,
  "id" | "name" | "type" | "standingStars" | "address" | "city" | "coverImageUrl"
> & { latitude: number; longitude: number };

export interface Quote {
  id: string;
  quoteNumber: string;
  eventRequestId: string;
  establishmentId: string;
  totalAmountCfa: Money;
  roomAmountCfa: Money;
  bedroomAmountCfa: Money;
  cateringAmountCfa: Money;
  discountCfa: Money;
  validUntil: string;
  status: string;
  notes?: string | null;
  createdAt: string;
  establishment?: { id: string; name: string; city: string; standingStars: number };
  eventRequest?: { id: string; referenceNumber: string; title: string; participantCount: number };
}
export interface EventRequest {
  id: string;
  referenceNumber: string;
  title: string;
  eventType: string;
  startDate: string;
  endDate: string;
  participantCount: number;
  bedroomCount: number;
  budgetLimitCfa?: Money | null;
  preferredCity: string;
  status: string;
  responseDeadline: string;
  specialRequests?: string | null;
  attachmentUrl?: string | null;
  createdAt: string;
  organization?: { id: string; legalName: string };
  targets?: { id: string; establishmentId: string; declinedAt?: string | null; declineReason?: string | null; establishment?: { id: string; name: string } | null }[];
  quotes: Quote[];
}
export interface Matrix {
  rfqReference: string;
  rfqTitle: string;
  participantCount: number;
  matrix: {
    quoteId: string;
    quoteNumber: string;
    hotelName: string;
    averageRating: number | null;
    responseHours: number;
    includedEquipments: string[];
    cancellationPolicy: string | null;
    city: string;
    standingStars: number;
    roomAmountCfa: Money;
    bedroomAmountCfa: Money;
    cateringAmountCfa: Money;
    discountCfa: Money;
    totalAmountCfa: Money;
    costPerParticipantCfa: number;
    validUntil: string;
    status: string;
  }[];
}
export interface Message {
  id: string;
  senderId: string;
  content: string;
  attachmentUrl?: string | null;
  /** Vide : message de l'organisation à tous les établissements */
  establishment?: { id: string; name: string } | null;
  createdAt: string;
  sender: { firstName: string; lastName: string };
}
export interface Payment {
  id: string;
  transactionRef: string;
  amountCfa: Money;
  method: string;
  status: string;
  paymentUrl?: string | null;
  createdAt: string;
  paidAt?: string | null;
}
export interface Refund {
  id: string;
  amountCfa: Money;
  keptCfa: Money;
  note?: string | null;
  /** L'argent est chez SeminairePro : `sentAt` reste vide tant qu'il n'est pas rendu */
  byPlatform?: boolean;
  sentAt?: string | null;
  sentNote?: string | null;
  createdAt: string;
}
export interface PayoutLine {
  reservationId: string;
  bookingNumber: string;
  endDate: string;
  state: "READY" | "LATER" | "WAITING";
  receivedCfa: number;
  refundedCfa: number;
  commissionCfa: number;
  paidOutCfa: number;
  amountCfa: number;
}
export interface Payout {
  id: string;
  amountCfa: Money;
  note: string;
  createdAt: string;
  lines: { amountCfa: Money; reservation: { bookingNumber: string } }[];
}
export interface Approval {
  id: string;
  level: number;
  action: "APPROVED" | "REJECTED";
  comments?: string | null;
  createdAt: string;
  approver?: { firstName: string; lastName: string };
}
export interface Organization {
  id: string;
  legalName: string;
  tradeName?: string | null;
  ninea?: string | null;
  rccm?: string | null;
  address: string;
  city: string;
  approvalProcessActive: boolean;
}
export interface Reservation {
  id: string;
  bookingNumber: string;
  startDate: string;
  endDate: string;
  totalPriceCfa: Money;
  depositPriceCfa: Money;
  status: string;
  optionExpiresAt?: string | null;
  cancelledReason?: string | null;
  createdAt: string;
  organization?: Organization;
  establishment?: Hotel;
  meetingRoom?: { name: string } | null;
  quote?: Quote;
  eventRequest?: EventRequest;
  approvals?: Approval[];
  payments?: Payment[];
  refunds?: Refund[];
  /** Reste à rembourser après une annulation ou un trop-perçu */
  refundDueCfa?: number;
  refundByPlatform?: boolean;
  review?: { id: string } | null;
}
export interface AvailabilityBlock {
  id: string;
  meetingRoomId?: string | null;
  startDate: string;
  endDate: string;
  reason?: string | null;
  isBlocked: boolean;
}
export interface Invoice {
  invoiceNumber: string;
  type: string;
  amountHtCfa: Money;
  vatAmountCfa: Money;
  amountTtcCfa: Money;
  issuedAt: string;
  dueDate: string;
}
export interface Member {
  id: string;
  userId: string;
  role: string;
  user: { id: string; email: string; firstName: string; lastName: string; phone: string; status: string };
}
