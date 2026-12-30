import { Response, NextFunction } from "express";
import { DOCUMENTS, InvoiceService, InvoiceType } from "../services/invoice.service";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import { respond } from "../utils/respond";

const typeOf = (req: AuthenticatedRequest): InvoiceType => {
  const type = String(req.query.type);
  return Object.keys(DOCUMENTS).includes(type) ? (type as InvoiceType) : "PRO_FORMA";
};

export class InvoiceController {
  static getInvoice = respond((req) => InvoiceService.getOrGenerateInvoice(req.params.reservationId, typeOf(req), req.user!));

  static async getPdf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { fileName, content } = await InvoiceService.generatePdf(req.params.reservationId, typeOf(req), req.user!);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      return res.send(content);
    } catch (err) {
      next(err);
    }
  }
}
