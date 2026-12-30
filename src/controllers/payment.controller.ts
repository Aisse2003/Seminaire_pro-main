import { PaymentService } from "../services/payment.service";
import { respond } from "../utils/respond";

export class PaymentController {
  static initiate = respond((req) => PaymentService.initiatePayment(req.body, req.user!), 201);
  /** Signature and content are checked by the route middlewares */
  static webhook = respond((req) => PaymentService.handleWebhook(req.body.transactionRef, req.body.status, req.body));
  static getStatus = respond((req) => PaymentService.getStatus(req.params.transactionRef, req.user!));
}
