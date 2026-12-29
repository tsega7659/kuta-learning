import { Router } from "express";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import {
    getChapaStatus,
    handleChapaWebhook,
    initializeChapaPayment,
    verifyChapaPayment,
} from "./controllers.js";

const router = Router();

// Public status check (never exposes keys)
router.get("/chapa/status", getChapaStatus);

// Chapa server-to-server webhook (verified via HMAC-SHA256 + Chapa verify API)
router.post("/chapa/webhook", handleChapaWebhook);

// Student Chapa checkout endpoints
router.post(
    "/chapa/initialize",
    authenticateToken,
    requireRole(["STUDENT"]),
    initializeChapaPayment
);
router.get(
    "/chapa/verify/:txRef",
    authenticateToken,
    requireRole(["STUDENT"]),
    verifyChapaPayment
);

export default router;
