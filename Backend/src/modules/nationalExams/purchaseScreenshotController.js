import multer from "multer";
import { prisma } from "../../prisma.js";
import {
    deleteLocalFile,
    saveBufferToLocalDisk,
} from "../../services/localStorageService.js";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
]);

export const screenshotUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
    fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_MIME_TYPES.has((file.mimetype || "").toLowerCase())) {
            return cb(new Error("Only JPEG, PNG, or WebP receipt screenshots are allowed."));
        }
        cb(null, true);
    },
});

export const uploadPurchaseScreenshot = async (req, res) => {
    try {
        const studentId = req.user?.id;
        const { purchaseId } = req.params;
        const uploadedFile = req.file || (Array.isArray(req.files) ? req.files[0] : null);

        if (!uploadedFile) {
            return res.status(400).json({
                message: "Payment screenshot image file is required (form field: 'screenshot' or 'file').",
            });
        }

        const purchase = await prisma.studentExamPurchase.findUnique({
            where: { id: purchaseId },
        });
        if (!purchase || purchase.studentId !== studentId) {
            return res.status(404).json({ message: "Purchase not found" });
        }
        if (purchase.status === "PAID") {
            return res.status(409).json({ message: "This purchase has already been confirmed." });
        }
        if (purchase.status === "CANCELLED") {
            return res.status(409).json({
                message: "Cancelled purchases cannot receive a screenshot. Create a new purchase request.",
            });
        }

        const saved = await saveBufferToLocalDisk(uploadedFile.buffer, {
            filename: uploadedFile.originalname,
            mimetype: uploadedFile.mimetype,
            prefix: "receipt",
        });

        const paymentReference =
            typeof req.body?.paymentReference === "string" && req.body.paymentReference.trim()
                ? req.body.paymentReference.trim().slice(0, 120)
                : purchase.paymentReference;
        const paymentNotes =
            typeof req.body?.paymentNotes === "string" && req.body.paymentNotes.trim()
                ? req.body.paymentNotes.trim().slice(0, 500)
                : purchase.paymentNotes;

        const oldScreenshotUrl = purchase.paymentScreenshotUrl;

        const updated = await prisma.studentExamPurchase.update({
            where: { id: purchaseId },
            data: {
                paymentMethod: "SCREENSHOT",
                paymentScreenshotUrl: saved.url,
                paymentReference,
                paymentNotes,
                rejectionReason: null,
            },
            include: {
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
            },
        });

        if (oldScreenshotUrl && oldScreenshotUrl !== saved.url) {
            await deleteLocalFile(oldScreenshotUrl);
        }

        return res.json({
            message: "Payment screenshot uploaded. Waiting for Super Admin verification.",
            purchase: updated,
        });
    } catch (err) {
        console.error("Upload purchase screenshot error:", err);
        return res.status(500).json({ message: "Failed to upload payment screenshot" });
    }
};
