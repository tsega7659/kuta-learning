import crypto from "node:crypto";

const DEFAULT_CHAPA_BASE_URL = "https://api.chapa.co/v1";

const getChapaBaseUrl = () =>
    (process.env.CHAPA_BASE_URL || DEFAULT_CHAPA_BASE_URL).trim().replace(/\/+$/, "");

const getChapaSecretKey = () => (process.env.CHAPA_SECRET_KEY || "").trim();

const getChapaWebhookSecret = () => (process.env.CHAPA_WEBHOOK_SECRET || "").trim();

export const isChapaConfigured = () => Boolean(getChapaSecretKey());

export const getChapaMode = () => {
    const key = getChapaSecretKey();
    if (!key) return "unconfigured";
    return key.startsWith("CHASECK_TEST-") ? "test" : "live";
};

export const hasWebhookSecret = () => Boolean(getChapaWebhookSecret());

export const sanitizeChapaText = (value, maxLength, fallback = "Kuta Learning") => {
    const cleaned = String(value || "")
        .replace(/[^a-zA-Z0-9\s\-_.]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return (cleaned || fallback).slice(0, maxLength);
};

/**
 * Generates a unique Chapa tx_ref (<= 50 chars, alphanumeric & hyphens only).
 */
export const generateChapaTxRef = (purchaseId) => {
    const shortId = String(purchaseId || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .slice(0, 12);
    const rand = crypto.randomBytes(4).toString("hex");
    return `kuta-${shortId}-${Date.now()}-${rand}`.slice(0, 50);
};

/**
 * Initializes a Chapa hosted checkout transaction.
 */
export const initializeChapaTransaction = async ({
    amount,
    currency = "ETB",
    email,
    firstName,
    lastName,
    phoneNumber,
    txRef,
    callbackUrl,
    returnUrl,
    title = "Kuta Learning",
    description = "National exam and short notes access",
}) => {
    const secretKey = getChapaSecretKey();
    if (!secretKey) {
        throw new Error("CHAPA_SECRET_KEY is not configured");
    }

    const payload = {
        amount: String(Number(amount).toFixed(2)),
        currency: String(currency || "ETB").toUpperCase(),
        email,
        first_name: sanitizeChapaText(firstName, 40, "Student"),
        last_name: sanitizeChapaText(lastName, 40, "Kuta"),
        tx_ref: txRef,
        customization: {
            title: sanitizeChapaText(title, 16, "Kuta Learning"),
            description: sanitizeChapaText(description, 100, "Exam and short notes purchase"),
        },
        ...(phoneNumber ? { phone_number: String(phoneNumber).trim() } : {}),
        ...(callbackUrl ? { callback_url: callbackUrl } : {}),
        ...(returnUrl ? { return_url: returnUrl } : {}),
    };

    const response = await fetch(`${getChapaBaseUrl()}/transaction/initialize`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${secretKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.status !== "success" || !data?.data?.checkout_url) {
        const message =
            (typeof data?.message === "string" && data.message) ||
            (data?.message && JSON.stringify(data.message)) ||
            `Chapa initialization failed (${response.status})`;
        const err = new Error(message);
        err.status = 502;
        err.chapaResponse = data;
        throw err;
    }

    return {
        txRef,
        checkoutUrl: data.data.checkout_url,
        raw: data,
    };
};

/**
 * Verifies a transaction directly with Chapa's verify API.
 */
export const verifyChapaTransaction = async (txRef) => {
    const secretKey = getChapaSecretKey();
    if (!secretKey) {
        throw new Error("CHAPA_SECRET_KEY is not configured");
    }

    const response = await fetch(
        `${getChapaBaseUrl()}/transaction/verify/${encodeURIComponent(txRef)}`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${secretKey}`,
            },
        }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const message =
            (typeof data?.message === "string" && data.message) ||
            `Chapa verification failed (${response.status})`;
        const err = new Error(message);
        err.status = response.status === 404 ? 404 : 502;
        err.chapaResponse = data;
        throw err;
    }

    const txData = data?.data || {};
    const status = String(txData.status || "").toLowerCase();
    return {
        ok: data?.status === "success" && status === "success",
        status,
        amount: Number(txData.amount),
        currency: String(txData.currency || "").toUpperCase(),
        txRef: txData.tx_ref || txRef,
        reference: txData.reference || null,
        email: txData.email || null,
        raw: data,
    };
};

/**
 * Verifies Chapa webhook HMAC-SHA256 signature using CHAPA_WEBHOOK_SECRET.
 */
export const verifyChapaWebhookSignature = (rawBody, signatureHeader) => {
    const secret = getChapaWebhookSecret();
    if (!secret) {
        // No webhook secret configured; caller still re-verifies with Chapa API directly
        return true;
    }
    if (!rawBody || !signatureHeader) {
        return false;
    }

    const computed = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");

    const sigBuffer = Buffer.from(String(signatureHeader).trim().toLowerCase(), "utf8");
    const expectedBuffer = Buffer.from(computed.toLowerCase(), "utf8");
    if (sigBuffer.length !== expectedBuffer.length) {
        return false;
    }
    return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
};
