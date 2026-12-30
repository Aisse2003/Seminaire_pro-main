import { Request, Response, NextFunction } from "express";
import { verifyToken, TokenPayload } from "../utils/auth";
import { AuthService } from "../services/auth.service";

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
}

/**
 * Middleware to verify JWT authentication token from Authorization header.
 * The rights come from the database, not from the token: a suspended account is refused at once.
 */
export async function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Jeton d'authentification manquant." },
    });
  }

  const token = authHeader.split(" ")[1];
  const decoded = verifyToken(token);

  if (!decoded) {
    return res.status(401).json({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Jeton invalide ou expiré." },
    });
  }

  try {
    const session = await AuthService.currentSession(decoded);
    if (!session) {
      return res.status(401).json({
        success: false,
        error: { code: "SESSION_ENDED", message: "Votre accès a changé. Reconnectez-vous." },
      });
    }
    req.user = session;
  } catch (err) {
    return next(err);
  }
  next();
}

/** Reads the token when there is one, without requiring it. For public pages that show more to their owner. */
export async function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.split(" ")[1];
  const decoded = token ? verifyToken(token) : null;
  try {
    if (decoded) req.user = (await AuthService.currentSession(decoded)) ?? undefined;
  } catch (err) {
    return next(err);
  }
  next();
}
