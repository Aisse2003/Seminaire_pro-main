import { AppError } from "../middlewares/error.middleware";

export const badRequest = (message: string, code = "BAD_REQUEST") => new AppError(message, 400, code);
export const unauthorized = (message: string, code = "UNAUTHORIZED") => new AppError(message, 401, code);
export const forbidden = (message: string) => new AppError(message, 403, "FORBIDDEN");
export const notFound = (message: string) => new AppError(message, 404, "NOT_FOUND");
export const conflict = (message: string, code = "CONFLICT") => new AppError(message, 409, code);
