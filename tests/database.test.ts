import { createHmac } from "crypto";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import request from "supertest";
import type { Express } from "express";
import type { PrismaClient } from "@prisma/client";

/** Real PostgreSQL, dedicated to tests: mocks cannot show double bookings or concurrent payments. */
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.PAYMENT_SIMULATION_SECRET = "secret-de-test";
for (const name of ["DEXPAY_PUBLIC_KEY", "DEXPAY_API_SECRET"]) process.env[name] = "";
process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "photos-"));
process.env.DOCUMENT_DIR = mkdtempSync(path.join(tmpdir(), "documents-"));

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
    return request(app).post("/api/v1/payments/webhook/simulation").set("Content-Type", "application/json")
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

  describe("Recherche par lieu", () => {
    const found = async (query: Record<string, string>) => {
      const res = await request(app).get("/api/v1/establishments/search").query({ ...query, limit: "100" });
      return (res.body.data as { id: string }[]).map((h) => h.id);
    };
    it("retrouve un hôtel par région, département, ville et site, et corrige sa région", async () => {
      const { AuthService } = await import("../src/services/auth.service");
      const h: any = await AuthService.registerHotel({ ...person("cap"), name: "Hôtel du Cap", type: "HOTEL", standingStars: 4, city: "Diembéring", region: "Dakar", address: "Plage", description: "Hôtel de test" } as any);
      const id = h.establishment.id;
      expect(h.establishment.region).toBe("Ziguinchor");
      await call("put", `/admin/hotels/${id}/status`, admin, { status: "ACTIVE" });
      for (const query of <Record<string, string>[]>[{ region: "Ziguinchor" }, { department: "Oussouye" }, { city: "Diembéring" }, { city: "cap skirring" }, { region: "Ziguinchor", department: "Oussouye", city: "Cap Skirring" }]) {
        const ids = await found(query);
        expect(ids).toContain(id);
        expect(ids).not.toContain(hotelId);
      }
      expect(await found({ region: "Dakar" })).not.toContain(id);
      expect(await found({ department: "Dakar" })).toContain(hotelId);
      expect(await found({ department: "Inconnu" })).toEqual([]);
    });
    it("cherche une grande ville avec toutes ses communes", async () => {
      await prisma.establishment.update({ where: { id: hotelId }, data: { city: "Dakar-Plateau" } });
      expect(await found({ city: "Dakar" })).toContain(hotelId);
      expect(await found({ city: "Ouakam" })).not.toContain(hotelId);
      await prisma.establishment.update({ where: { id: hotelId }, data: { city: "Dakar" } });
    });
    it("donne la liste des lieux", async () => {
      const { regions, sites } = (await request(app).get("/api/v1/establishments/places")).body.data;
      const communes = Object.values(regions as Record<string, Record<string, string[]>>).flatMap((d) => Object.values(d).flat());
      expect([Object.keys(regions).length, communes.length, new Set(communes).size]).toEqual([14, 558, 558]);
      for (const s of sites) for (const c of s.communes) expect(communes).toContain(c);
    });
  });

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

  describe("Remboursements", () => {
    const refund = (reservationId: string, amountCfa: number, keptCfa = 0, note?: string) => call("post", "/payments/refunds", hotel, { reservationId, amountCfa, keptCfa, note });
    const commission = async (reservationId: string) => Number((await prisma.commission.findUniqueOrThrow({ where: { reservationId } })).amountCfa);
    const due = async (id: string) => (await call("get", `/reservations/${id}`, org)).data.refundDueCfa;
    async function paidThenCancelled(day: number) {
      const id = await confirmed(day);
      await notify((await pay(id, 200000)).data.payment.transactionRef, "SUCCESS").expect(200);
      expect(await due(id)).toBe(0);
      expect((await call("post", `/reservations/${id}/cancel`, org, { reason: "Report" })).status).toBe(200);
      return id;
    }

    it("suit le remboursement d'une réservation annulée et réduit la commission", async () => {
      const id = await paidThenCancelled(33);
      expect(await due(id)).toBe(200000);
      expect((await refund(id, 200001)).code).toBe("AMOUNT_TOO_HIGH");
      expect((await refund(id, 150000, 50000)).code).toBe("VALIDATION_ERROR"); // no reason given
      expect((await refund(id, 150000, 50000, "Annulation tardive")).data.refundDueCfa).toBe(0);
      expect(await due(id)).toBe(0);
      expect(await commission(id)).toBe(5000);
      expect((await refund(id, 1)).code).toBe("NOTHING_TO_REFUND");
    });

    it("n'enregistre qu'une fois deux remboursements simultanés", async () => {
      const id = await paidThenCancelled(34);
      expect((await Promise.all([refund(id, 200000), refund(id, 200000)])).map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await commission(id)).toBe(0);
    });

    it("réserve l'enregistrement à l'hôtel, et rend un trop-perçu en entier", async () => {
      const id = await confirmed(35);
      const late = (await pay(id, 200000)).data.payment;
      await prisma.payment.update({ where: { id: late.id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
      await notify((await pay(id, 60000)).data.payment.transactionRef, "SUCCESS");
      await notify(late.transactionRef, "SUCCESS");
      expect(await due(id)).toBe(60000);
      expect((await call("post", "/payments/refunds", org, { reservationId: id, amountCfa: 60000 })).status).toBe(403);
      expect((await refund(id, 0, 60000, "Frais")).code).toBe("OVERPAYMENT_NOT_KEEPABLE");
      expect((await refund(id, 60000)).status).toBe(201);
      expect(await commission(id)).toBe(20000);
    });
  });

  describe("Brouillons, devis et validation", () => {
    const rfqBody = (extra: object = {}) => ({
      title: "Brouillon", eventType: "SEMINAIRE", startDate: at(70, 9), endDate: at(70, 18), participantCount: 5,
      preferredCity: "Dakar", targetEstablishmentIds: [hotelId], responseDeadline: at(5, 12), ...extra,
    });

    it("ne relance pas les hôtels pour un brouillon", async () => {
      const draft = await call("post", "/event-requests", org, rfqBody({ draft: true }));
      expect((await call("post", `/event-requests/${draft.data.id}/remind`, org)).status).toBe(409);
      const sent = await call("post", "/event-requests", org, rfqBody());
      expect((await call("post", `/event-requests/${sent.data.id}/remind`, org)).data.pendingHotelIds).toEqual([hotelId]);
    });

    it("empêche un hôtel suspendu d'envoyer un devis et une organisation d'y réserver", async () => {
      const ready = await quote(at(71, 9), at(71, 18));
      const waiting = await call("post", "/event-requests", org, rfqBody());
      await call("put", `/admin/hotels/${hotelId}/status`, admin, { status: "SUSPENDED" });
      const q = await call("post", "/quotes", hotel, { eventRequestId: waiting.data.id, establishmentId: hotelId, roomAmountCfa: 1000, bedroomAmountCfa: 0, cateringAmountCfa: 0, validUntil: at(9, 12) });
      const h = await hold(ready.data.id, at(71, 9), at(71, 18), roomId);
      await call("put", `/admin/hotels/${hotelId}/status`, admin, { status: "ACTIVE" });
      expect([q.status, h.status, h.code]).toEqual([403, 409, "HOTEL_UNAVAILABLE"]);
    });

    it("exige une vraie réponse oui ou non pour valider un hôtel", async () => {
      for (const body of [{ approve: "false" }, {}]) expect((await call("post", `/admin/hotels/${hotelId}/validate`, admin, body)).status).toBe(400);
      expect((await prisma.establishment.findUniqueOrThrow({ where: { id: hotelId } })).status).toBe("ACTIVE");
    });
  });

  describe("Pièces jointes", () => {
    const pdf = Buffer.from("%PDF-1.4 confidentiel").toString("base64");
    const open = (url: string, token?: string) => { const r = request(app).get(`/api/v1${url}`); return token ? r.set("Authorization", `Bearer ${token}`) : r; };

    it("n'ouvre un document qu'aux participants de la demande", async () => {
      const { AuthService } = await import("../src/services/auth.service");
      const other: any = await AuthService.registerOrganization({ ...person("autre"), legalName: "Autre", address: "Rue 3", city: "Dakar", country: "Sénégal" } as any);
      const otherHotel: any = await AuthService.registerHotel({ ...person("hotel2"), name: "Hôtel 2", type: "HOTEL", standingStars: 4, city: "Dakar", region: "Dakar", address: "Rue 4", description: "Autre hôtel de test" } as any);
      const { url } = (await call("post", "/uploads", org, { contentBase64: pdf, isPrivate: true })).data;
      expect(url).toMatch(/^\/uploads\/documents\//);
      expect((await open(url, hotel)).status).toBe(404); // not attached yet

      const body = { title: "Avec document", eventType: "SEMINAIRE", startDate: at(72, 9), endDate: at(72, 18), participantCount: 5, preferredCity: "Dakar", targetEstablishmentIds: [hotelId], responseDeadline: at(5, 12), attachmentUrl: url };
      const draft = await call("post", "/event-requests", org, { ...body, draft: true });
      expect((await open(url, hotel)).status).toBe(404); // drafts are not visible to hotels
      expect((await call("put", `/event-requests/${draft.data.id}`, org, body)).status).toBe(200);
      const res = await open(url, hotel);
      expect([res.status, res.headers["content-type"], res.headers["cache-control"]]).toEqual([200, "application/pdf", "private, no-store"]);

      expect((await open(url)).status).toBe(401);
      for (const token of [other.token, otherHotel.token]) expect((await open(url, token)).status).toBe(404);
      expect((await request(app).get(url)).status).toBe(404); // the public folder does not serve it
      // Attaching someone else's document to one's own request does not open it
      expect((await call("post", "/event-requests", other.token, body)).status).toBe(400);
      expect((await open(`/uploads/documents/${orgId}/..%2F..%2Fpackage.json`, org)).status).toBe(404);

      const reply = (await call("post", "/uploads", hotel, { contentBase64: pdf, isPrivate: true })).data.url;
      expect((await call("post", `/event-requests/${draft.data.id}/messages`, hotel, { content: "Voici", attachmentUrl: reply })).status).toBe(201);
      expect((await open(reply, org)).status).toBe(200);
      expect((await open(reply, other.token)).status).toBe(404);
    });

    it("laisse les photos publiques", async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
      const { url } = (await call("post", "/uploads", hotel, { contentBase64: png })).data;
      expect((await request(app).get(new URL(url).pathname)).status).toBe(200);
    });
  });

  it("ferme les sessions ouvertes quand le mot de passe change", async () => {
    const { AuthService } = await import("../src/services/auth.service");
    const { createPasswordToken } = await import("../src/utils/auth");
    const who = person("session");
    const { user, token }: any = await AuthService.registerOrganization({ ...who, legalName: "Session", address: "Rue 5", city: "Dakar", country: "Sénégal" } as any);
    expect((await call("get", "/auth/me", token)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100)); // token dates are in whole seconds
    await AuthService.resetPassword(createPasswordToken(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }), "1h"), "Nouveau2026x");
    expect((await call("get", "/auth/me", token)).status).toBe(401);
    const again: any = await AuthService.login({ email: who.email, password: "Nouveau2026x" });
    expect((await call("get", "/auth/me", again.token)).status).toBe(200);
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
