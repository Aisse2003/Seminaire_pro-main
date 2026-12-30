import { Router } from "express";
import { env } from "../config/env";
import { UploadSchema } from "../dtos";
import { authenticate } from "../middlewares/auth.middleware";
import { rateLimiter } from "../middlewares/security.middleware";
import { validate } from "../middlewares/validate.middleware";
import { UploadService } from "../services/upload.service";
import { respond } from "../utils/respond";

const router = Router();

router.post(
  "/",
  authenticate,
  rateLimiter(15 * 60 * 1000, 60),
  validate(UploadSchema),
  respond(async (req) => {
    const name = await UploadService.save(req.body.contentBase64);
    return { url: `${env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`}/uploads/${name}` };
  }, 201)
);

export default router;
