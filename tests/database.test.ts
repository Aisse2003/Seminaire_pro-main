import { createHmac } from "crypto";
import request from "supertest";
import type { Express } from "express";
import type { PrismaClient } from "@prisma/client";

/** Real PostgreSQL, dedicated to tests: mocks cannot show double bookings or concurrent payments. */
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.WAVE_WEBHOOK_SECRET = "secret-de-test";

const DAY = 24 * 3600 * 1000;
const at = (days: number, hour: number) => new Date((Math.floor(Date.now() / DAY) + days) * DAY + hour * 3600 * 1000).toISOString();

(url ? describe : describe.skip)("RÈGLES MÉTIER SUR UNE VRAIE BASE", () => {
  let app: Express, prisma: PrismaClient;
  let org: string, hotel: string, admin: string, orgId: string, hotelId: string, orgUserId: string, roomId: string;
  const tag = Date.now().toString(36);
  let phone = Math.floor(Math.random() * 1e6) * 100;

  const call = async (method: "post" | "get" | "put", path: string, token: string, body: object = {}) => {
    const res = await request(app)[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`).send(body);
    return { status: res.status, data: res.body.data, code: res.body.error?.code };
  };
  const person = (name: string) => ({ firstName: "Test", lastName: "Test", email: `${name}-${tag}@test.sn`, phone: `+22178${String(phone++).padStart(8, "0")}`, password: "Test2026x" });

  /** A request of the organization with its quote. */
  async function quote(start: string, end: string, bedrooms = 0, bedroomAmountCfa = 0) {
    const rfq = await call("post", "/event-requests", org, {
      title: "Séminaire", eventType: "SEMINAIRE", startDate: start, endDate: end, participantCount: 20, bedroomCount: bedrooms,
      preferredCity: "Dakar", targetEstablishmentIds: [hotelId], responseDeadline: at(5, 12),
    });
    expect(rfq.status).toBe(201);
    return call("post", "/quotes", hotel, { eventRequestId: rfq.data.id, establishmentId: hotelId, roomAmountCfa: 200000, bedroomAmountCfa, cateringAmountCfa: 0, validUntil: at(9, 12) });
  }
  const hold = (quoteId: string, startDate: string, endDate: string, meetingRoomId?: string) =>
    call("post", "/reservations/hold-option", org, { quoteId, startDate, endDate, meetingRoomId });

  async function confirmed(day: number) {
    const q = await quote(at(day, 9), at(day, 18));
    const r = await hold(q.data.id, at(day, 9), at(day, 18), roomId);
    expect((await call("post", "/reservations/approve", org, { reservationId: r.data.id, level: 3, action: "APPROVED" })).status).toBe(200);
    return r.data.id as string;
  }
  const pay = (reservationId: string, amountCfa: number) => call("post", "/payments/initiate", org, { reservationId, amountCfa, method: "MOBILE_MONEY_WAVE" });
  const notify = (transactionRef: string, status: string) => {
    const body = JSON.stringify({ transactionRef, status });
    return request(app).post("/api/v1/payments/webhook/wave").set("Content-Type", "application/json")
      .set("X-Webhook-Signature", createHmac("sha256", "secret-de-test").update(body).digest("hex")).send(body);
  };

  beforeAll(async () => {
    app = (await import("../src/index")).default;
    prisma = (await import("../src/config/db")).prisma;
    const { AuthService } = await import("../src/services/auth.service");
    const { generateToken } = await import("../src/utils/auth");
    const h: any = await AuthService.registerHotel({ ...person("hotel"), name: "Hôtel Test", type: "HOTEL", standingStars: 4, city: "Dakar", region: "Dakar", address: "Rue 1", description: "Hôtel de test", ninea: `H${tag}`, rccm: "RC" } as any);
    const o: any = await AuthService.registerOrganization({ ...person("org"), legalName: "Org Test", address: "Rue 2", city: "Dakar", country: "Sénégal" } as any);
    hotel = h.token; hotelId = h.establishment.id;
    org = o.token; orgId = o.organization.id; orgUserId = o.user.id;
    const a = await prisma.user.create({ data: { ...{ firstName: "A", lastName: "A", email: `admin-${tag}@test.sn`, phone: `admin-${tag}` }, passwordHash: "-", globalRole: "SUPER_ADMIN", status: "ACTIVE" } });
    admin = generateToken({ userId: a.id, email: a.email, globalRole: "SUPER_ADMIN" });
    expect((await call("put", `/admin/hotels/${hotelId}/status`, admin, { status: "ACTIVE" })).status).toBe(200);
    roomId = (await prisma.meetingRoom.create({ data: { establishmentId: hotelId, name: "Salle A", areaSqm: 100, halfDayPriceCfa: 1, fullDayPriceCfa: 2 } })).id;
    await prisma.bedroom.createMany({ data: [{ establishmentId: hotelId, roomType: "Simple", stockQuantity: 6, pricePerNightCfa: 1 }, { establishmentId: hotelId, roomType: "Suite", stockQuantity: 4, pricePerNightCfa: 1 }] });
  }, 30000);
  afterAll(() => prisma?.$disconnect());

  describe("Dates du devis", () => {
    it("refuse des dates hors de la demande, accepte celles de la demande", async () => {
      const q = await quote(at(20, 9), at(21, 18));
      for (const [s, e] of [[at(40, 9), at(70, 18)], [at(20, 9), at(22, 18)], [at(19, 9), at(21, 18)]]) {
        const r = await hold(q.data.id, s, e, roomId);
        expect([r.status, r.code]).toEqual([400, "DATES_OUTSIDE_QUOTE"]);
      }
      expect((await hold(q.data.id, at(20, 9), at(21, 18), roomId)).status).toBe(201);
    });

    it("accepte les dates du formulaire, envoyées sans les secondes", async () => {
      const start = new Date(new Date(at(23, 9)).getTime() + 42_500).toISOString();
      const q = await quote(start, at(23, 18));
      expect((await hold(q.data.id, at(23, 9), at(23, 18), roomId)).status).toBe(201);
    });
  });

  describe("Paiements", () => {
    it("refuse un second paiement simultané, même lancé au même instant", async () => {
      const id = await confirmed(30);
      const results = await Promise.all([pay(id, 200000), pay(id, 200000), pay(id, 200000)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(results.find((r) => r.status === 409)!.code).toBe("PAYMENT_IN_PROGRESS");
      // An operator refusal frees the amount at once
      const first = results.find((r) => r.status === 201)!;
      expect((await notify(first.data.payment.transactionRef, "FAILED")).status).toBe(200);
      expect((await pay(id, 200000)).status).toBe(201);
    });

    it("accepte l'acompte puis le solde", async () => {
      const id = await confirmed(31);
      for (const amount of [60000, 140000]) await notify((await pay(id, amount)).data.payment.transactionRef, "SUCCESS").expect(200);
      expect((await prisma.reservation.findUniqueOrThrow({ where: { id } })).status).toBe("FULLY_PAID");
      expect(Number((await prisma.commission.findUniqueOrThrow({ where: { reservationId: id } })).amountCfa)).toBe(20000);
    });

    it("signale un trop-perçu quand un paiement abandonné est validé en retard, sans gonfler la commission", async () => {
      const id = await confirmed(32);
      const late = (await pay(id, 200000)).data.payment;
      await prisma.payment.update({ where: { id: late.id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
      const deposit = (await pay(id, 60000)).data.payment;
      await notify(deposit.transactionRef, "SUCCESS").expect(200);
      await notify(late.transactionRef, "SUCCESS").expect(200);
      const notices = await prisma.notification.findMany({ where: { userId: orgUserId, title: "Trop-perçu" } });
      expect(notices.map((n) => n.body)).toEqual([expect.stringContaining("60000 FCFA")]);
      expect(Number((await prisma.commission.findUniqueOrThrow({ where: { reservationId: id } })).amountCfa)).toBe(20000);
    });
  });

  describe("Chambres (stock de 10)", () => {
    it("refuse un devis avec plus de chambres que la fiche", async () => {
      const q = await quote(at(50, 9), at(51, 18), 11, 500000);
      expect([q.status, q.code]).toEqual([400, "NOT_ENOUGH_BEDROOMS"]);
      expect((await quote(at(50, 9), at(51, 18), 11, 0)).status).toBe(201);
    });

    it("ne dépasse jamais le stock, même avec des demandes simultanées", async () => {
      const quotes = await Promise.all([1, 2, 3].map(() => quote(at(52, 9), at(54, 18), 5, 500000)));
      const results = await Promise.all(quotes.map((q) => hold(q.data.id, at(52, 9), at(54, 18))));
      expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409]);
      expect(results.find((r) => r.status === 409)!.code).toBe("BEDROOMS_UNAVAILABLE");
    });

    it("compte la nuit commune de deux événements du même jour, pas le jour de départ", async () => {
      const book = async (s: string, e: string) => hold((await quote(s, e, 6, 500000)).data.id, s, e);
      expect((await book(at(60, 8), at(60, 12))).status).toBe(201);
      expect((await book(at(60, 14), at(60, 18))).status).toBe(409);
      expect((await book(at(61, 8), at(62, 12))).status).toBe(201);
      expect((await book(at(62, 14), at(63, 12))).status).toBe(201);
    });
  });

  describe("Accès (jeton déjà émis)", () => {
    const tries = async () => (await call("get", "/event-requests", org)).status;

    it("suit le rôle actuel", async () => {
      await prisma.organizationUser.updateMany({ where: { userId: orgUserId }, data: { role: "ORG_VIEWER" } });
      expect((await call("get", "/auth/me", org)).data.orgRole).toBe("ORG_VIEWER");
      await prisma.organizationUser.updateMany({ where: { userId: orgUserId }, data: { role: "ORG_ADMIN" } });
    });

    it("coupe l'accès d'une organisation suspendue et le rend à la réactivation", async () => {
      expect(await tries()).toBe(200);
      await call("put", `/admin/organizations/${orgId}/status`, admin, { status: "SUSPENDED" });
      expect(await tries()).toBe(401);
      await call("put", `/admin/organizations/${orgId}/status`, admin, { status: "ACTIVE" });
      expect(await tries()).toBe(200);
    });

    it("coupe l'accès d'un hôtel fermé et d'une personne retirée", async () => {
      await call("put", `/admin/hotels/${hotelId}/status`, admin, { status: "DEACTIVATED" });
      expect((await call("get", "/establishments/dashboard", hotel)).status).toBe(401);
      await prisma.organizationUser.deleteMany({ where: { userId: orgUserId } });
      expect(await tries()).toBe(401);
    });
  });
});
