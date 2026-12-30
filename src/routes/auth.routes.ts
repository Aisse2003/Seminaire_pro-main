import { Router } from "express";
import { AuthController } from "../controllers/auth.controller";
import { validate } from "../middlewares/validate.middleware";
import { authenticate } from "../middlewares/auth.middleware";
import { rateLimiter } from "../middlewares/security.middleware";
import { RegisterOrgSchema, RegisterHotelSchema, LoginSchema, ForgotPasswordSchema, ResetPasswordSchema } from "../dtos";

const router = Router();

// Strict limits on the routes an attacker would hammer
const quarterHour = 15 * 60 * 1000;
router.use("/login", rateLimiter(quarterHour, 30));
router.use("/register", rateLimiter(quarterHour, 20));
router.use(["/forgot-password", "/reset-password"], rateLimiter(quarterHour, 10));

router.post("/register/organization", validate(RegisterOrgSchema), AuthController.registerOrg);
router.post("/register/hotel", validate(RegisterHotelSchema), AuthController.registerHotel);
router.post("/login", validate(LoginSchema), AuthController.login);
router.post("/forgot-password", validate(ForgotPasswordSchema), AuthController.forgotPassword);
router.post("/reset-password", validate(ResetPasswordSchema), AuthController.resetPassword);
router.get("/me", authenticate, AuthController.getMe);

export default router;
