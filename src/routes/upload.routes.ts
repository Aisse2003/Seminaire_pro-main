import { readFile } from "fs/promises";
import { Router } from "express";
import { env } from "../config/env";
import { UploadSchema } from "../dtos";
import { authenticate, AuthenticatedRequest } from "../middlewares/auth.middleware";
import { rateLimiter } from "../middlewares/security.middleware";
import { validate } from "../middlewares/validate.middleware";
import { EventRequestService } from "../services/eventRequest.service";
import { UploadService } from "../services/upload.service";
import { forbidden } from "../utils/errors";
import { respond } from "../utils/respond";

const router = Router();

router.post(
  "/",
  authenticate,
  rateLimiter(15 * 60 * 1000, 60),
  validate(UploadSchema),
  respond(async (req) => {
    if (req.body.isPrivate) {
      const owner = req.user!.orgId ?? req.user!.hotelId;
      if (!owner) throw forbidden("Aucune organisation ni hôtel associé.");
      return { url: `/uploads/documents/${owner}/${await UploadService.save(req.body.contentBase64, owner)}` };
    }
    const name = await UploadService.save(req.body.contentBase64);
    return { url: `${env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`}/uploads/${name}` };
  }, 201)
);

router.get("/documents/:ownerId/:name", authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { ownerId, name } = req.params;
    const file = await UploadService.documentPath(ownerId, name);
    await EventRequestService.assertAttachmentReadable(`/uploads/documents/${ownerId}/${name}`, req.user!);
    res.setHeader("Cache-Control", "private, no-store");
    res.type(name.slice(name.lastIndexOf(".")));
    res.send(await readFile(file));
  } catch (err) {
    next(err);
  }
});

export default router;
