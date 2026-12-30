import { createHmac } from "crypto";

process.env.PAYMENT_SIMULATION_SECRET = "secret-de-test";
for (const name of ["DEXPAY_PUBLIC_KEY", "DEXPAY_API_SECRET"]) process.env[name] = "";

import type { Express } from "express";
import request from "supertest";

const updateHotel = jest.fn().mockResolvedValue({ id: "hotel-1" });
const findPayment = jest.fn().mockResolvedValue(null);
jest.mock("../src/config/db", () => ({
  prisma: {
    // The test tokens use the hotel as user id
    user: {
      findUnique: async ({ where }: any) => ({
        id: where.id, email: "h@test.sn", status: "ACTIVE", globalRole: "USER", organizationUsers: [],
        establishmentUsers: [{ establishmentId: where.id, role: "HOTEL_ADMIN", establishment: { status: "ACTIVE" } }],
      }),
    },
    establishment: { update: (args: unknown) => updateHotel(args) },
    payment: { findUnique: () => findPayment() },
    reservation: { findUnique: jest.fn().mockResolvedValue({ id: "res-1", organizationId: "org-1", establishmentId: "hotel-1" }) },
    eventRequest: { findUnique: jest.fn().mockResolvedValue({ id: "rfq-1", organizationId: "org-1", targets: [{ establishmentId: "hotel-1" }] }) },
  },
}));

describe("SÉCURITÉ", () => {
  let app: Express;
  let hotelToken: string;
  let otherHotelToken: string;

  beforeAll(async () => {
    app = (await import("../src/index")).default;
    const { generateToken } = await import("../src/utils/auth");
    const hotel = (hotelId: string) => generateToken({ userId: hotelId, email: "h@test.sn", globalRole: "USER", hotelId, hotelRole: "HOTEL_ADMIN" });
    hotelToken = hotel("hotel-1");
    otherHotelToken = hotel("hotel-2");
  });

  const body = JSON.stringify({ transactionRef: "PAY-1", status: "SUCCESS" });
  const webhook = () => request(app).post("/api/v1/payments/webhook/simulation").set("Content-Type", "application/json");

  it("refuse une notification de paiement sans signature (401)", async () => {
    expect((await webhook().send(body)).status).toBe(401);
    expect(findPayment).not.toHaveBeenCalled();
  });

  it("refuse une signature calculée sur un autre contenu (401)", async () => {
    const signature = createHmac("sha256", "secret-de-test").update("autre").digest("hex");
    expect((await webhook().set("X-Webhook-Signature", signature).send(body)).status).toBe(401);
  });

  it("traite une notification signée (ici : transaction inconnue, 404)", async () => {
    const signature = createHmac("sha256", "secret-de-test").update(body).digest("hex");
    expect((await webhook().set("X-Webhook-Signature", signature).send(body)).status).toBe(404);
  });

  it("refuse les notifications d'un opérateur non configuré (503)", async () => {
    expect((await request(app).post("/api/v1/payments/webhook/dexpay").send({})).status).toBe(503);
  });

  it("ignore les champs qu'un hôtel n'a pas le droit de modifier", async () => {
    const res = await request(app)
      .put("/api/v1/establishments/my-profile")
      .set("Authorization", `Bearer ${hotelToken}`)
      .send({ city: "Saly", status: "ACTIVE", subscriptionTier: "PREMIUM" });
    expect(res.status).toBe(200);
    expect(updateHotel).toHaveBeenCalledWith({ where: { id: "hotel-1" }, data: { city: "Saly" } });
  });

  it("cache à un hôtel les réservations et demandes des autres (404)", async () => {
    for (const path of ["/reservations/res-1", "/event-requests/rfq-1", "/event-requests/rfq-1/messages"]) {
      const res = await request(app).get(`/api/v1${path}`).set("Authorization", `Bearer ${otherHotelToken}`);
      expect(res.status).toBe(404);
    }
  });

  it("refuse un fichier dont le contenu n'est ni une image ni un PDF (400)", async () => {
    const res = await request(app)
      .post("/api/v1/uploads")
      .set("Authorization", `Bearer ${hotelToken}`)
      .send({ contentBase64: Buffer.from("<script>alert(1)</script>").toString("base64") });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("BAD_FILE_TYPE");
  });
});
