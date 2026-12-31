import { PaymentService } from "../services/payment.service";
import { PayoutService } from "../services/payout.service";
import { respond } from "../utils/respond";

export class PaymentController {
  static initiate = respond((req) => PaymentService.initiatePayment(req.body, req.user!), 201);
  /** Signature and content are checked by the route middlewares */
  static dexpayWebhook = respond((req) => PaymentService.handleDexpayNotification(req.body));
  static simulate = respond((req) => PaymentService.simulate(req.body.transactionRef, req.body.status));
  static refund = respond((req) => PaymentService.recordRefund(req.body, req.user!), 201);
  static payouts = respond(() => PayoutService.overview());
  static hotelPayouts = respond((req) => PayoutService.forHotel(req.user!));
  static recordPayout = respond((req) => PayoutService.record(req.body, req.user!), 201);
  static refundSent = respond((req) => PayoutService.refundSent(req.params.id, req.body.note, req.user!));
  static getStatus = respond((req) => PaymentService.getStatus(req.params.transactionRef, req.user!));
}
