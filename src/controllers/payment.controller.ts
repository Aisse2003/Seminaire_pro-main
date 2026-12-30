import { PaymentService } from "../services/payment.service";
import { respond } from "../utils/respond";

export class PaymentController {
  static initiate = respond((req) => PaymentService.initiatePayment(req.body, req.user!), 201);
  /** Signature and content are checked by the route middlewares */
  static dexpayWebhook = respond((req) => PaymentService.handleDexpayNotification(req.body));
  static simulate = respond((req) => PaymentService.simulate(req.body.transactionRef, req.body.status));
  static refund = respond((req) => PaymentService.recordRefund(req.body, req.user!), 201);
  static getStatus = respond((req) => PaymentService.getStatus(req.params.transactionRef, req.user!));
}
