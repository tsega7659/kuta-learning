import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
    generateChapaTxRef,
    sanitizeChapaText,
    verifyChapaWebhookSignature,
} from "./chapaService.js";

test("generateChapaTxRef produces unique alphanumeric/hyphen refs <= 50 chars", () => {
    const ref1 = generateChapaTxRef("12345678-abcd-ef01-2345-678901234567");
    const ref2 = generateChapaTxRef("12345678-abcd-ef01-2345-678901234567");
    assert.notEqual(ref1, ref2);
    assert.ok(ref1.length <= 50);
    assert.match(ref1, /^[a-zA-Z0-9-]+$/);
});

test("sanitizeChapaText strips unsupported characters and enforces max length", () => {
    assert.equal(sanitizeChapaText("Kuta Learning!!! (Grade 12)", 16), "Kuta Learning Gr");
    assert.equal(sanitizeChapaText("", 16, "Fallback"), "Fallback");
});

test("verifyChapaWebhookSignature accepts valid HMAC-SHA256 and rejects tampered signature", () => {
    const previous = process.env.CHAPA_WEBHOOK_SECRET;
    process.env.CHAPA_WEBHOOK_SECRET = "test_webhook_secret_123";
    try {
        const rawBody = Buffer.from(JSON.stringify({ tx_ref: "kuta-test-1", status: "success" }));
        const validSig = crypto
            .createHmac("sha256", process.env.CHAPA_WEBHOOK_SECRET)
            .update(rawBody)
            .digest("hex");

        assert.equal(verifyChapaWebhookSignature(rawBody, validSig), true);
        assert.equal(verifyChapaWebhookSignature(rawBody, "deadbeef"), false);
        assert.equal(verifyChapaWebhookSignature(rawBody, ""), false);
    } finally {
        if (previous === undefined) delete process.env.CHAPA_WEBHOOK_SECRET;
        else process.env.CHAPA_WEBHOOK_SECRET = previous;
    }
});
