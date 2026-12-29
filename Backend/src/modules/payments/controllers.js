import { prisma } from "../../prisma.js";
import {
    generateChapaTxRef,
    getChapaMode,
    hasWebhookSecret,
    initializeChapaTransaction,
    isChapaConfigured,
    verifyChapaTransaction,
    verifyChapaWebhookSignature,
} from "./chapaService.js";

const purchaseInclude = {
    exam: {
        select: {
            id: true,
            title: true,
            year: true,
            gradeLevel: true,
            subject: { select: { id: true, name: true } },
        },
    },
    subject: {
        select: { id: true, name: true, code: true },
    },
};

const splitStudentName = (fullName) => {
    const parts = String(fullName || "Student Kuta")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return {
        firstName: parts[0] || "Student",
        lastName: parts.slice(1).join(" ") || "Kuta",
    };
};

const buildDescription = (purchase) => {
    if (purchase.allSubjects) {
        return `All subjects Grade ${purchase.gradeLevel || ""}`.trim();
    }
    if (purchase.scopeLevel === "YEAR" && purchase.year) {
        return `Year ${purchase.year} exams bundle`;
    }
    if (purchase.exam?.title) {
        return purchase.exam.title;
    }
    if (purchase.subject?.name) {
        return `${purchase.subject.name} bundle`;
    }
    return "Kuta Learning exam and notes access";
};

const finalizeVerifiedPurchase = async (purchase, verification) => {
    if (purchase.status === "PAID") {
        return { alreadyPaid: true, purchase };
    }
    if (verification.currency !== "ETB") {
        return {
            errorStatus: 400,
            errorMessage: `Unexpected payment currency: ${verification.currency || "unknown"}`,
        };
    }
    if (!Number.isFinite(verification.amount) || verification.amount + 0.01 < Number(purchase.amount)) {
        return {
            errorStatus: 400,
            errorMessage: `Paid amount (${verification.amount}) is less than required (${purchase.amount})`,
        };
    }

    const updated = await prisma.studentExamPurchase.update({
        where: { id: purchase.id },
        data: {
            status: "PAID",
            paidAt: new Date(),
            paymentMethod: "CHAPA",
            chapaReference: verification.reference || purchase.chapaReference,
            paymentReference: verification.reference || verification.txRef || purchase.paymentReference,
            rejectionReason: null,
        },
        include: purchaseInclude,
    });

    return { alreadyPaid: false, purchase: updated };
};

// ── GET /api/payments/chapa/status ────────────────────────────────────────────
export const getChapaStatus = (_req, res) => {
    res.json({
        configured: isChapaConfigured(),
        mode: getChapaMode(),
        webhookSecretConfigured: hasWebhookSecret(),
    });
};

// ── POST /api/payments/chapa/initialize ───────────────────────────────────────
export const initializeChapaPayment = async (req, res) => {
    try {
        if (!isChapaConfigured()) {
            return res.status(503).json({
                message: "Chapa payments are not configured on the server yet. Please use screenshot upload.",
                configured: false,
            });
        }

        const studentId = req.user.id;
        const { purchaseId, returnUrl, phoneNumber } = req.body || {};
        if (!purchaseId) {
            return res.status(400).json({ message: "purchaseId is required" });
        }

        const [purchase, user] = await Promise.all([
            prisma.studentExamPurchase.findUnique({
                where: { id: purchaseId },
                include: purchaseInclude,
            }),
            prisma.user.findUnique({
                where: { id: studentId },
                select: {
                    email: true,
                    studentProfile: { select: { name: true, phone: true } },
                },
            }),
        ]);

        if (!purchase || purchase.studentId !== studentId) {
            return res.status(404).json({ message: "Purchase not found" });
        }
        if (purchase.status === "PAID") {
            return res.status(409).json({
                message: "This purchase has already been paid.",
                purchase,
            });
        }
        if (purchase.status === "CANCELLED") {
            return res.status(409).json({
                message: "This purchase was cancelled. Please create a new purchase request.",
            });
        }
        if (!Number.isFinite(Number(purchase.amount)) || Number(purchase.amount) <= 0) {
            return res.status(400).json({
                message: "Purchase amount must be greater than 0 ETB for Chapa checkout.",
            });
        }
        if (!user?.email) {
            return res.status(400).json({
                message: "A valid email address is required on your account for Chapa checkout.",
            });
        }

        const txRef = generateChapaTxRef(purchase.id);
        const { firstName, lastName } = splitStudentName(user.studentProfile?.name);
        const callbackUrl =
            (process.env.CHAPA_CALLBACK_URL || "").trim() ||
            `${req.protocol}://${req.get("host")}/api/payments/chapa/webhook`;
        const resolvedReturnUrl =
            (typeof returnUrl === "string" && returnUrl.trim()) ||
            (process.env.CHAPA_RETURN_URL || "").trim() ||
            undefined;

        const initialized = await initializeChapaTransaction({
            amount: purchase.amount,
            currency: "ETB",
            email: user.email,
            firstName,
            lastName,
            phoneNumber: phoneNumber || user.studentProfile?.phone || undefined,
            txRef,
            callbackUrl,
            returnUrl: resolvedReturnUrl,
            title: "Kuta Learning",
            description: buildDescription(purchase),
        });

        await prisma.studentExamPurchase.update({
            where: { id: purchase.id },
            data: {
                paymentMethod: "CHAPA",
                chapaTxRef: initialized.txRef,
                chapaCheckoutUrl: initialized.checkoutUrl,
            },
        });

        return res.json({
            purchaseId: purchase.id,
            txRef: initialized.txRef,
            checkoutUrl: initialized.checkoutUrl,
            amount: purchase.amount,
            currency: "ETB",
            status: purchase.status,
            mode: getChapaMode(),
        });
    } catch (err) {
        console.error("Initialize Chapa payment error:", err);
        return res.status(err.status || 500).json({
            message: err.message || "Failed to initialize Chapa payment",
        });
    }
};

// ── GET /api/payments/chapa/verify/:txRef ─────────────────────────────────────
export const verifyChapaPayment = async (req, res) => {
    try {
        if (!isChapaConfigured()) {
            return res.status(503).json({
                message: "Chapa payments are not configured on the server yet.",
                configured: false,
            });
        }

        const studentId = req.user.id;
        const txRef = String(req.params.txRef || "").trim();
        if (!txRef) {
            return res.status(400).json({ message: "txRef is required" });
        }

        const purchase = await prisma.studentExamPurchase.findUnique({
            where: { chapaTxRef: txRef },
            include: purchaseInclude,
        });
        if (!purchase || purchase.studentId !== studentId) {
            return res.status(404).json({ message: "Chapa transaction not found" });
        }
        if (purchase.status === "PAID") {
            return res.json({
                message: "Payment already verified and access granted",
                verified: true,
                status: "PAID",
                purchase,
            });
        }

        const verification = await verifyChapaTransaction(txRef);
        if (!verification.ok) {
            return res.status(400).json({
                message: `Payment is not completed yet (status: ${verification.status || "pending"})`,
                verified: false,
                chapaStatus: verification.status,
                purchase,
            });
        }

        const result = await finalizeVerifiedPurchase(purchase, verification);
        if (result.errorStatus) {
            return res.status(result.errorStatus).json({
                message: result.errorMessage,
                verified: false,
            });
        }

        return res.json({
            message: "Payment verified and access granted",
            verified: true,
            status: "PAID",
            purchase: result.purchase,
        });
    } catch (err) {
        console.error("Verify Chapa payment error:", err);
        return res.status(err.status || 500).json({
            message: err.message || "Failed to verify Chapa payment",
        });
    }
};

// ── POST /api/payments/chapa/webhook ──────────────────────────────────────────
export const handleChapaWebhook = async (req, res) => {
    try {
        const signature =
            req.get("x-chapa-signature") || req.get("chapa-signature") || "";
        const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));

        if (!verifyChapaWebhookSignature(rawBody, signature)) {
            console.warn("[chapa-webhook] Invalid webhook signature rejected");
            return res.status(401).json({ message: "Invalid webhook signature" });
        }

        const txRef = String(req.body?.tx_ref || req.body?.data?.tx_ref || "").trim();
        if (!txRef) {
            return res.status(400).json({ message: "Missing tx_ref in webhook payload" });
        }

        const purchase = await prisma.studentExamPurchase.findUnique({
            where: { chapaTxRef: txRef },
            include: purchaseInclude,
        });
        if (!purchase) {
            console.warn("[chapa-webhook] Purchase not found for tx_ref:", txRef);
            return res.status(404).json({ message: "Purchase not found" });
        }
        if (purchase.status === "PAID") {
            return res.json({ received: true, alreadyPaid: true });
        }

        if (!isChapaConfigured()) {
            console.error("[chapa-webhook] CHAPA_SECRET_KEY missing; cannot verify transaction");
            return res.status(503).json({ message: "Chapa is not configured" });
        }

        // Defense in depth: always verify directly with Chapa before unlocking access
        const verification = await verifyChapaTransaction(txRef);
        if (!verification.ok) {
            return res.json({
                received: true,
                verified: false,
                chapaStatus: verification.status,
            });
        }

        const result = await finalizeVerifiedPurchase(purchase, verification);
        if (result.errorStatus) {
            console.warn("[chapa-webhook] Verification mismatch:", result.errorMessage, txRef);
            return res.status(result.errorStatus).json({ message: result.errorMessage });
        }

        return res.json({
            received: true,
            verified: true,
            purchaseId: result.purchase.id,
        });
    } catch (err) {
        console.error("[chapa-webhook] Error handling webhook:", err);
        return res.status(500).json({ message: "Webhook processing failed" });
    }
};
