import { Request, Response, NextFunction } from "express";

/**
 * Custom Operational Application Error Class.
 */
export class AppError extends Error {
  public statusCode: number;
  public code: string;
  public details?: any;

  constructor(message: string, statusCode: number = 400, code: string = "BAD_REQUEST", details?: any) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Database errors a user can understand. Anything else stays generic. */
function fromPrisma(err: any): AppError | null {
  if (err?.code === "P2002") return new AppError("Cet enregistrement existe déjà.", 409, "ALREADY_EXISTS");
  if (err?.code === "P2025") return new AppError("Enregistrement introuvable.", 404, "NOT_FOUND");
  if (err?.type === "entity.too.large") return new AppError("Le fichier est trop volumineux.", 413, "TOO_LARGE");
  if (err?.type === "entity.parse.failed") return new AppError("Requête illisible.", 400, "BAD_REQUEST");
  return null;
}

/**
 * Centralized Global Error Handling Middleware with normalized error envelope.
 * Unexpected errors are logged but never described to the client.
 */
export function errorHandler(err: any, req: Request, res: Response, next: NextFunction) {
  const known = err instanceof AppError ? err : fromPrisma(err);
  const statusCode = known?.statusCode ?? 500;
  const code = known?.code ?? "INTERNAL_SERVER_ERROR";
  const message = known?.message ?? "Une erreur interne du serveur est survenue.";
  const details = known?.details;

  if (statusCode >= 500) {
    console.error(`🚨 [CRITICAL_ERROR] ${req.method} ${req.path}`, err);
  } else {
    console.warn(`⚠️ [CLIENT_ERROR] ${req.method} ${req.path} - Code: ${code} | Message: ${message}`);
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details && { details }),
    },
  });
}
