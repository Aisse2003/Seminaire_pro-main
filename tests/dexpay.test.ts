import { createHmac } from "crypto";
import request from "supertest";
import type { Express } from "express";
import type { PrismaClient } from "@prisma/client";

/** Real database, imitated DEXPAY: its answers copy those of the test environment. */
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
const SECRET = "sk_test_secret";
Object.assign(process.env, {
  DEXPAY_API_URL: "https://dexpay.test/api/v1", DEXPAY_PUBLIC_KEY: "pk_test_public", DEXPAY_API_SECRET: SECRET,
  DEXPAY_RETURN_URL: "https://app.example.com", DEXPAY_WEBHOOK_URL: "https://api.example.com/api/v1/payments/webhook/dexpay", DEXPAY_CLIENT_PAYS_FEES: "",
  PAYMENT_SIMULATION_SECRET: "simulation",
});

const DAY = 24 * 3600 * 1000;
const at = (days: number, hour: number) => new Date((Math.floor(Date.now() / DAY) + days) * DAY + hour * 3600 * 1000).toISOString();

(url ? describe : describe.skip)("PAIEMENT EN LIGNE DEXPAY", () => {
  let app: Express, prisma: PrismaClient, PaymentService: typeof import("../src/services/payment.service").PaymentService;
  let org: string, hotel: string, hotelId: string, roomId: string, day = 200;
  const tag = Date.now().toString(36);
  const sessions = new Map<string, any>();
  let down = false, sent: any[] = [];

  const call = async (method: "post" | "get", path: string, token: string, body: object = {}) => {
    const res = await request(app)[method](`/api/v1${path}`).set("Authorization", `Bearer ${token}`).send(body);
    return { status: res.status, data: res.body.data, code: res.body.error?.code };
  };
  async function confirmed() {
    const [s, e] = [at(++day, 9), at(day, 18)];
    const rfq = await call("post", "/event-requests", org, { title: "Séminaire", eventType: "SEMINAIRE", startDate: s, endDate: e, participantCount: 20, preferredCity: "Dakar", targetEstablishmentIds: [hotelId], responseDeadline: at(5, 12) });
    const q = await call("post", "/quotes", hotel, { eventRequestId: rfq.data.id, establishmentId: hotelId, roomAmountCfa: 200000, bedroomAmountCfa: 0, cateringAmountCfa: 0, validUntil: at(9, 12) });
    const r = await call("post", "/reservations/hold-option", org, { quoteId: q.data.id, startDate: s, endDate: e, meetingRoomId: roomId });
    expect((await call("post", "/reservations/approve", org, { reservationId: r.data.id, level: 3, action: "APPROVED" })).status).toBe(200);
    return r.data.id as string;
  }
  const pay = (reservationId: string, amountCfa = 200000, method = "MOBILE_MONEY_WAVE") => call("post", "/payments/initiate", org, { reservationId, amountCfa, method });
  const notify = (reference: string, secret = SECRET) => {
    const body = JSON.stringify({ event: "checkout.completed", reference, status: "completed", operator: "wave" });
    return request(app).post("/api/v1/payments/webhook/dexpay").set("Content-Type", "application/json").set("X-Webhook-Signature", createHmac("sha256", secret).update(body).digest("hex")).send(body);
  };
  const statusOf = async (id: string) => (await prisma.reservation.findUniqueOrThrow({ where: { id } })).status;
  const age = (ref: string, minutes: number) => prisma.payment.update({ where: { transactionRef: ref }, data: { createdAt: new Date(Date.now() - minutes * 60_000) } });

  beforeAll(async () => {
    jest.spyOn(global, "fetch").mockImplementation(async (input: any, init: any) => {
      const path = String(input).replace("https://dexpay.test/api/v1/checkout-sessions", "");
      if (down) throw new TypeError("fetch failed");
      expect(init.headers).toMatchObject({ "x-api-key": "pk_test_public", "x-api-secret": SECRET });
      if (init.method === "POST") {
        const body = JSON.parse(init.body);
        sent.push(body);
        const session = { ...body, status: "initiated", isSandbox: true, payment_url: `https://checkout.dexpay.africa/sandbox/${body.reference}` };
        sessions.set(body.reference, session);
        return new Response(JSON.stringify({ status: 201, data: session }), { status: 201 });
      }
      const session = sessions.get(decodeURIComponent(path.slice(1)));
      return session ? new Response(JSON.stringify(session)) : new Response(JSON.stringify({ statusCode: 404 }), { status: 404 });
    });
    app = (await import("../src/index")).default;
    prisma = (await import("../src/config/db")).prisma;
    ({ PaymentService } = await import("../src/services/payment.service"));
    const { AuthService } = await import("../src/services/auth.service");
    const person = (name: string, n: number) => ({ firstName: "Test", lastName: "Test", email: `${name}-dex-${tag}@test.sn`, phone: `+22176${n}${String(Date.now()).slice(-8)}`, password: "Test2026x" });
    const h: any = await AuthService.registerHotel({ ...person("hotel", 1), name: "Hôtel Dex", type: "HOTEL", standingStars: 4, city: "Dakar", region: "Dakar", address: "Rue 1", description: "Hôtel de test", ninea: `D${tag}`, rccm: "RC" } as any);
    const o: any = await AuthService.registerOrganization({ ...person("org", 2), legalName: "Org Dex", address: "Rue 2", city: "Dakar", country: "Sénégal" } as any);
    hotel = h.token; hotelId = h.establishment.id; org = o.token;
    await prisma.establishment.update({ where: { id: hotelId }, data: { status: "ACTIVE" } });
    roomId = (await prisma.meetingRoom.create({ data: { establishmentId: hotelId, name: "Salle D", areaSqm: 100, halfDayPriceCfa: 1, fullDayPriceCfa: 2 } })).id;
  }, 30000);
  beforeEach(() => { down = false; sent = []; });
  afterAll(async () => { jest.restoreAllMocks(); await prisma?.$disconnect(); });

  it("dit si DEXPAY accepte nos clés depuis ce serveur, sans créer de paiement", async () => {
    const { DexpayService } = await import("../src/services/dexpay.service");
    const health = async () => (await request(app).get("/api/v1/health")).body.onlinePaymentReady;
    DexpayService.ready = null;
    (global.fetch as jest.Mock).mockImplementationOnce(async () => new Response(JSON.stringify({ message: "Adresse IP non autorisée" }), { status: 403 }));
    await DexpayService.checkAccess();
    expect(await health()).toBe(false);
    await DexpayService.checkAccess();
    expect([await health(), sent]).toEqual([true, []]);
  });

  it("ouvre une page de paiement au bon montant, avec retour sur la réservation", async () => {
    const id = await confirmed();
    const { status, data } = await pay(id, 60000);
    const ref = data.payment.transactionRef;
    expect([status, data.paymentUrl]).toEqual([201, `https://checkout.dexpay.africa/sandbox/${ref}`]);
    expect(sent).toEqual([expect.objectContaining({
      reference: ref, amount: 60000, currency: "XOF", client_support_fee: false,
      success_url: `https://app.example.com/organisation/reservations/${id}?paiement=${ref}`, webhook_url: process.env.DEXPAY_WEBHOOK_URL,
    })]);
    expect(await statusOf(id)).toBe("CONFIRMED");
  });

  it("ne crédite que ce que DEXPAY confirme, une seule fois", async () => {
    const id = await confirmed(), ref = (await pay(id)).data.payment.transactionRef;
    expect((await notify(ref, "autre-secret")).status).toBe(401);
    await notify(ref).expect(200); // announces "completed", but DEXPAY still says "initiated"
    expect(await statusOf(id)).toBe("CONFIRMED");
    sessions.get(ref).status = "completed";
    expect((await Promise.all([notify(ref), notify(ref), notify(ref)])).map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await statusOf(id)).toBe("FULLY_PAID");
    const { data } = await call("get", `/reservations/${id}`, org);
    expect(data.payments).toHaveLength(1);
    expect(data.payments[0]).not.toHaveProperty("providerRaw");
    expect(await prisma.notification.count({ where: { title: "Paiement reçu", body: { contains: data.bookingNumber }, user: { email: `org-dex-${tag}@test.sn` } } })).toBe(1);
  });

  it("refuse de créditer un montant ou un environnement différent", async () => {
    for (const change of [{ amount: 100 }, { isSandbox: false }, { currency: "GNF" }]) {
      const id = await confirmed(), ref = (await pay(id)).data.payment.transactionRef;
      Object.assign(sessions.get(ref), { status: "completed", ...change });
      await notify(ref).expect(200);
      expect(await statusOf(id)).toBe("CONFIRMED");
      expect(await prisma.auditLog.count({ where: { action: "PAYMENT_MISMATCH", payloadAfter: { contains: ref } } })).toBe(1);
    }
  }, 20000);

  it("relit le statut au retour du client, sans attendre la notification", async () => {
    const id = await confirmed(), ref = (await pay(id)).data.payment.transactionRef;
    sessions.get(ref).status = "completed";
    down = true;
    expect((await call("get", `/payments/status/${ref}`, org)).data.status).toBe("PENDING");
    down = false;
    expect((await call("get", `/payments/status/${ref}`, org)).data.status).toBe("SUCCESS");
    expect(await statusOf(id)).toBe("FULLY_PAID");
  });

  it("libère le montant quand DEXPAY ne répond pas ou que le client renonce", async () => {
    const id = await confirmed();
    down = true;
    const failed = await pay(id);
    expect([failed.status, failed.code]).toEqual([503, "PAYMENT_UNAVAILABLE"]);
    down = false;
    const ref = (await pay(id)).data.payment.transactionRef;
    sessions.get(ref).status = "cancelled";
    await notify(ref).expect(200);
    expect((await pay(id)).status).toBe(201);
  });

  it("rattrape une notification perdue, même après l'expiration", async () => {
    const [a, b] = [await confirmed(), await confirmed()];
    const [refA, refB] = [(await pay(a)).data.payment.transactionRef, (await pay(b)).data.payment.transactionRef];
    sessions.get(refA).status = "completed";
    await age(refB, 31);
    await PaymentService.syncPending();
    expect([await statusOf(a), (await prisma.payment.findUniqueOrThrow({ where: { transactionRef: refB } })).status]).toEqual(["FULLY_PAID", "FAILED"]);
    sessions.get(refB).status = "completed";
    await PaymentService.syncPending();
    expect(await statusOf(b)).toBe("FULLY_PAID");
  });

  it("n'envoie chez DEXPAY ni virement, ni montant invalide, et n'y laisse pas simuler un paiement", async () => {
    const id = await confirmed();
    expect((await pay(id, 99)).code).toBe("INVALID_AMOUNT");
    expect((await pay(id, 1000.5)).code).toBe("INVALID_AMOUNT");
    expect((await pay(id, 1000, "BANK_TRANSFER")).data.paymentUrl).toBeNull();
    expect(sent).toEqual([]);
    const ref = (await pay(id, 1000)).data.payment.transactionRef;
    const body = JSON.stringify({ transactionRef: ref, status: "SUCCESS" });
    const res = await request(app).post("/api/v1/payments/webhook/simulation").set("Content-Type", "application/json").set("X-Webhook-Signature", createHmac("sha256", "simulation").update(body).digest("hex")).send(body);
    expect(res.status).toBe(409);
  });

  describe("Reversements aux hôtels", () => {
    let admin: string;
    const paid = async (amount = 200000) => {
      const id = await confirmed(), ref = (await pay(id, amount)).data.payment.transactionRef;
      sessions.get(ref).status = "completed";
      await notify(ref).expect(200);
      return id;
    };
    const over = (id: string) => prisma.reservation.update({ where: { id }, data: { startDate: new Date(Date.now() - 2 * DAY), endDate: new Date(Date.now() - DAY), meetingRoomId: null } });
    const overview = async () => (await call("get", "/admin/payouts", admin)).data;
    const mine = async () => (await overview()).hotels.find((h: any) => h.id === hotelId) ?? { readyCfa: 0, lines: [] };
    const line = async (id: string) => (await mine()).lines.find((l: any) => l.reservationId === id);
    const payout = (amountCfa: number, token = admin, note = "Wave 123") => call("post", "/admin/payouts", token, { establishmentId: hotelId, amountCfa, note });
    const refund = (reservationId: string, amountCfa: number, keptCfa = 0) => call("post", "/payments/refunds", hotel, { reservationId, amountCfa, keptCfa, note: "Conditions" });
    const cancel = (id: string) => call("post", `/reservations/${id}/cancel`, org, { reason: "Report" });

    beforeAll(async () => {
      const { generateToken } = await import("../src/utils/auth");
      const a = await prisma.user.create({ data: { firstName: "A", lastName: "A", email: `admin-dex-${tag}@test.sn`, phone: `admin-dex-${tag}`, passwordHash: "-", globalRole: "FINANCIAL_MANAGER", status: "ACTIVE" } });
      admin = generateToken({ userId: a.id, email: a.email, globalRole: "FINANCIAL_MANAGER" });
    });

    it("reverse la part de l'hôtel après l'événement, commission gardée, une seule fois", async () => {
      const id = await paid();
      expect(await line(id)).toMatchObject({ state: "LATER", receivedCfa: 200000, commissionCfa: 20000, amountCfa: 180000 });
      expect((await payout(180000)).code).toBe("NOTHING_TO_PAY_OUT");
      await over(id);
      expect((await mine()).readyCfa).toBe(180000);
      expect((await payout(180000, hotel)).status).toBe(403);
      expect((await payout(180000, org)).status).toBe(403);
      expect((await payout(200000)).code).toBe("AMOUNT_CHANGED");
      expect((await Promise.all([payout(180000), payout(180000), payout(180000)])).map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await line(id)).toBeUndefined();
      expect((await prisma.commission.findUniqueOrThrow({ where: { reservationId: id } })).isPaidToPlatform).toBe(true);
      const seen = (await call("get", "/payments/payouts", hotel)).data;
      expect([Number(seen.history[0].amountCfa), seen.history[0].note]).toEqual([180000, "Wave 123"]);
      expect((await call("get", "/payments/payouts", org)).status).toBe(403);
    });

    it("après une annulation : attend la décision de l'hôtel, rembourse le client, reverse le reste", async () => {
      const id = await paid();
      expect((await cancel(id)).status).toBe(200);
      expect(await line(id)).toMatchObject({ state: "WAITING", amountCfa: 0 });
      expect((await call("get", `/reservations/${id}`, hotel)).data.refundByPlatform).toBe(true);
      expect((await refund(id, 150000, 50000)).status).toBe(201);
      // 50000 kept by the hotel, minus 10 %
      expect(await line(id)).toMatchObject({ state: "READY", refundedCfa: 150000, commissionCfa: 5000, amountCfa: 45000 });

      const due = (await overview()).refunds.find((r: any) => r.reservation.id === id);
      expect(Number(due.amountCfa)).toBe(150000);
      const sentBy = (token: string) => call("post", `/admin/refunds/${due.id}/sent`, token, { note: "OM 77" });
      expect((await sentBy(hotel)).status).toBe(403);
      expect((await Promise.all([sentBy(admin), sentBy(admin)])).map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await overview()).refunds.some((r: any) => r.reservation.id === id)).toBe(false);
      expect((await call("get", `/reservations/${id}`, org)).data.refunds[0]).toMatchObject({ byPlatform: true, sentNote: "OM 77" });
      expect((await payout(45000)).status).toBe(201);
    });

    it("ne doit rien à l'hôtel quand tout est remboursé", async () => {
      const id = await paid();
      await cancel(id);
      expect((await refund(id, 200000)).status).toBe(201);
      expect(await line(id)).toBeUndefined();
    });

    it("ne reverse jamais un trop-perçu, et déduit un remboursement décidé après l'envoi", async () => {
      const id = await confirmed(), late = (await pay(id)).data.payment.transactionRef;
      await age(late, 31);
      const deposit = (await pay(id, 60000)).data.payment.transactionRef;
      for (const ref of [deposit, late]) { sessions.get(ref).status = "completed"; await notify(ref).expect(200); }
      await over(id);
      expect(await line(id)).toMatchObject({ receivedCfa: 260000, refundedCfa: 60000, amountCfa: 180000 });
      expect((await payout(180000)).status).toBe(201);
      expect((await refund(id, 60000)).status).toBe(201);
      expect(await line(id)).toBeUndefined();

      // Exceptional correction after the payout
      await prisma.refund.create({ data: { reservationId: id, amountCfa: 30000, byPlatform: true } });
      expect((await mine()).readyCfa).toBe(-30000);
      expect((await payout(-30000)).status).toBe(400);
      const next = await paid();
      await over(next);
      expect((await mine()).readyCfa).toBe(150000);
      expect((await payout(150000)).status).toBe(201);
      expect((await mine()).readyCfa).toBe(0);
    });
  });
});

describe("RÉGLAGES DEXPAY", () => {
  const load = (vars: Record<string, string>) => {
    let error = "";
    const before = { ...process.env };
    Object.assign(process.env, { JWT_SECRET: "x".repeat(40), ...vars });
    jest.isolateModules(() => { try { require("../src/services/dexpay.service"); } catch (e) { error = (e as Error).message; } });
    process.env = before;
    return error;
  };
  it("refuse de démarrer avec des clés réelles hors production, mélangées, ou une adresse locale", () => {
    const real = { DEXPAY_PUBLIC_KEY: "pk_live_x", DEXPAY_API_SECRET: "sk_live_x" };
    expect(load({})).toBe("");
    expect(load(real)).toContain("hors production");
    expect(load({ ...real, NODE_ENV: "production" })).toBe("");
    expect(load({ DEXPAY_API_SECRET: "sk_live_x" })).toContain("même environnement");
    expect(load({ DEXPAY_PUBLIC_KEY: "" })).toContain("vont ensemble");
    expect(load({ DEXPAY_RETURN_URL: "http://localhost:5173" })).toContain("DEXPAY_RETURN_URL");
  });
});
