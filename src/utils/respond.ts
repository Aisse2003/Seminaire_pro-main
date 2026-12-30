import { Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";

/** Wraps a handler: sends its result in the standard envelope, forwards errors to the error middleware. */
export function respond(handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = await handler(req);
      return res.status(status).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };
}
