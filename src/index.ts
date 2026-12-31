import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import apiRoutes from "./routes";
import { errorHandler } from "./middlewares/error.middleware";
import { RawBodyRequest } from "./middlewares/webhook.middleware";
import { runMaintenance } from "./services/maintenance.service";
import { UploadService } from "./services/upload.service";
import { DexpayService } from "./services/dexpay.service";
import { sanitizeInputs, rateLimiter } from "./middlewares/security.middleware";

const app = express();
const PORT = process.env.PORT || 5000;

// Behind Nginx, set TRUST_PROXY=1: otherwise every visitor shares the same rate limit
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));
const API_PREFIX = process.env.API_PREFIX || "/api/v1";

// 1. OWASP Security Headers (Helmet HSTS, Content-Security-Policy, Frameguard)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// 2. CORS Policy (Cross-Origin Resource Sharing)
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "*",
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// 3. Body Parsing
app.use(
  express.json({
    limit: "10mb",
    // Payment webhooks are signed on the exact bytes received
    verify: (req, _res, buf) => {
      if ((req as RawBodyRequest).originalUrl.includes("/payments/webhook/")) (req as RawBodyRequest).rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// 4. HTTP Logger (Morgan)
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

// 5. OWASP Input Sanitization (XSS Protection)
app.use(sanitizeInputs);

// 6. Uploaded files, readable from the web app's own domain
app.use(
  "/uploads",
  express.static(UploadService.directory, {
    index: false,
    maxAge: "7d",
    setHeaders: (res) => res.setHeader("Cross-Origin-Resource-Policy", "cross-origin"),
  })
);

// 7. Global Rate Limiter: colleagues often share one IP address. Sign-in routes have stricter limits
app.use(rateLimiter(15 * 60 * 1000, Number(process.env.RATE_LIMIT_MAX) || 1000));

// 8. API Routes Mounting
app.use(API_PREFIX, apiRoutes);

// 9. Centralized Error Handler Middleware
app.use(errorHandler);

// Start Server if not testing
if (process.env.NODE_ENV !== "test") {
  // Expired options, reminders and completed events, every 5 minutes
  const maintain = () => runMaintenance().catch((err) => console.error("⚠️ Maintenance failed:", err));
  void maintain();
  setInterval(maintain, 5 * 60 * 1000).unref();
  void DexpayService.checkAccess();
  setInterval(() => void DexpayService.checkAccess(), 60 * 1000).unref();

  app.listen(PORT, () => {
    console.log(`🔒 [SeminairePro Backend API Hardened] Serveur sécurisé en cours d'exécution sur le port ${PORT}`);
    console.log(`📍 Endpoint Health Check: http://localhost:${PORT}${API_PREFIX}/health`);
  });
}

export default app;
