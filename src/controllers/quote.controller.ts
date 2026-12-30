import { QuoteService } from "../services/quote.service";
import { requireOrg } from "../utils/access";
import { respond } from "../utils/respond";

export class QuoteController {
  static createQuote = respond((req) => QuoteService.createQuote(req.body, req.user!), 201);
  static getReceivedQuotes = respond((req) => QuoteService.getReceivedQuotes(requireOrg(req.user)));
  static acceptQuote = respond((req) => QuoteService.acceptQuote(req.params.id, req.user!));
  static rejectQuote = respond((req) => QuoteService.rejectQuote(req.params.id, req.user!, typeof req.body?.notes === "string" ? req.body.notes : undefined));
}
