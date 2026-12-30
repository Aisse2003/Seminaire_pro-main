import { Request, Response, NextFunction } from "express";
import { ZodError, ZodTypeAny } from "zod";

/**
 * Express middleware to validate request payload against a Zod schema.
 * @param schema Zod schema object
 */
export function validate(schema: ZodTypeAny) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Keep only the declared fields: extra ones (status, subscriptionTier...) must never reach the database
      req.body = await schema.parseAsync(req.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Données de la requête invalides.",
            details: error.issues.map((e) => ({
              field: e.path.join("."),
              message: e.message,
            })),
          },
        });
      }
      next(error);
    }
  };
}
