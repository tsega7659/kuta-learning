import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import { Router } from "express";
import multer from "multer";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { prisma } from "../../prisma.js";
import {
    UPLOAD_LIMITS_MB,
    UPLOAD_MAX_BYTES,
    classifyUploadFile,
    getUploadLimitError,
} from "../../config/uploadLimits.js";
import {
    resolveLocalUploadPath,
    saveBufferToLocalDisk,
} from "../../services/localStorageService.js";

const router = Router();

const ALLOWED_EXTENSIONS = new Set([
    "jpg", "jpeg", "png", "gif", "webp", "svg",
    "mp4", "webm", "mov", "avi", "mkv",
    "mp3", "wav", "ogg", "m4a", "aac",
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "txt", "csv", "epub",
]);

const isAllowedUploadFile = (file) => {
    const mime = (file?.mimetype || "").toLowerCase();
    const ext = (file?.originalname || "").includes(".")
        ? file.originalname.split(".").pop().toLowerCase()
        : "";

    if (
        mime.startsWith("image/")
        || mime.startsWith("video/")
        || mime.startsWith("audio/")
        || mime === "application/pdf"
    ) {
        return true;
    }

    return ALLOWED_EXTENSIONS.has(ext);
};

const getDownloadContentType = (filename, fallback = "application/octet-stream") => {
    const ext = path.extname(filename).toLowerCase();
    const map = {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".mp3": "audio/mpeg",
        ".mp4": "video/mp4",
        ".txt": "text/plain; charset=utf-8",
        ".csv": "text/csv; charset=utf-8",
    };
    return map[ext] || fallback;
};

// Configure Multer to use memory storage; files are validated and persisted to UPLOADS_DIR
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: UPLOAD_MAX_BYTES },
});

router.get("/limits", authenticateToken, (req, res) => {
    res.json({ limitsMb: UPLOAD_LIMITS_MB });
});

const isBlockedRemoteHost = (hostname = "") => {
    const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!lower || lower === "localhost" || lower === "::1" || lower.endsWith(".local")) {
        return true;
    }
    if (/^127\./.test(lower) || /^10\./.test(lower) || /^169\.254\./.test(lower) || /^192\.168\./.test(lower)) {
        return true;
    }
    const octets = lower.match(/^172\.(\d+)\./);
    if (octets) {
        const second = Number(octets[1]);
        if (second >= 16 && second <= 31) return true;
    }
    return false;
};

const pipeRemoteFile = (targetUrl, res, safeFilename, disposition = "attachment", redirectsLeft = 5) =>
    new Promise((resolve, reject) => {
        if (redirectsLeft < 0) {
            reject(new Error("Too many redirects"));
            return;
        }
        let parsed;
        try {
            parsed = new URL(targetUrl);
        } catch {
            reject(new Error("Invalid remote URL"));
            return;
        }
        if (parsed.protocol !== "https:" || isBlockedRemoteHost(parsed.hostname)) {
            reject(new Error("Blocked remote download target"));
            return;
        }
        const protocol = https;
        const req = protocol.get(parsed.toString(), (upstream) => {
            if (upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers.location) {
                upstream.resume();
                const nextUrl = new URL(upstream.headers.location, parsed).toString();
                pipeRemoteFile(nextUrl, res, safeFilename, disposition, redirectsLeft - 1).then(resolve).catch(reject);
                return;
            }

            if (upstream.statusCode !== 200) {
                upstream.resume();
                reject(new Error(`Upstream ${upstream.statusCode}`));
                return;
            }

            if (!res.headersSent) {
                res.setHeader("Content-Disposition", `${disposition}; filename="${safeFilename}"`);
                const contentType = safeFilename.toLowerCase().endsWith(".pdf")
                    ? "application/pdf"
                    : upstream.headers["content-type"] || "application/octet-stream";
                res.setHeader("Content-Type", contentType);
                res.setHeader("X-Content-Type-Options", "nosniff");
                if (upstream.headers["content-length"]) {
                    res.setHeader("Content-Length", upstream.headers["content-length"]);
                }
            }
            upstream.pipe(res);
            upstream.on("end", resolve);
            upstream.on("error", reject);
        });
        req.on("error", reject);
    });

/**
 * GET /api/upload/download?url=<stored_path_or_url>&filename=<optional_name>&inline=true
 * Also supports ?noteId=<id> or ?chapterId=<id> for stored short-note PDFs.
 * Serves files from local disk storage (or proxies legacy external HTTPS URLs).
 */
router.get("/download", authenticateToken, async (req, res) => {
    try {
        const { url, filename, inline, noteId, chapterId } = req.query;
        if (noteId && chapterId) {
            return res.status(400).json({ message: "Specify either noteId or chapterId, not both" });
        }

        let fileUrl = url;
        let requestedFilename = filename;
        if (noteId || chapterId) {
            if (req.user.role !== "CONTENT_MANAGER") {
                return res.status(403).json({ message: "Only content managers can access stored note files this way" });
            }

            const fileRecord = noteId
                ? await prisma.shortNote.findUnique({
                    where: { id: noteId },
                    select: { title: true, pdfUrl: true },
                })
                : await prisma.noteChapter.findUnique({
                    where: { id: chapterId },
                    select: { title: true, pdfUrl: true },
                });
            if (!fileRecord?.pdfUrl) {
                return res.status(404).json({ message: "The requested note PDF was not found" });
            }

            fileUrl = fileRecord.pdfUrl;
            requestedFilename = requestedFilename || `${fileRecord.title}.pdf`;
        }

        if (!fileUrl || typeof fileUrl !== "string") {
            return res.status(400).json({ message: "Missing url query parameter" });
        }

        let safeFilename = (requestedFilename || path.basename(fileUrl.split("?")[0]) || "document.pdf")
            .replace(/[^\w\-.]/g, "_");
        if ((noteId || chapterId) && !safeFilename.toLowerCase().endsWith(".pdf")) {
            safeFilename = `${safeFilename}.pdf`;
        }
        const disposition = inline === "true" && safeFilename.toLowerCase().endsWith(".pdf")
            ? "inline"
            : "attachment";

        // 1. Local disk file (`/uploads/...` or full URL targeting `/uploads/...`)
        const localPath = resolveLocalUploadPath(fileUrl);
        if (localPath) {
            try {
                const stat = await fs.promises.stat(localPath);
                if (!stat.isFile()) {
                    return res.status(404).json({ message: "Uploaded file not found on server" });
                }
                res.setHeader("Content-Disposition", `${disposition}; filename="${safeFilename}"`);
                res.setHeader("Content-Type", getDownloadContentType(safeFilename));
                res.setHeader("Content-Length", stat.size);
                res.setHeader("X-Content-Type-Options", "nosniff");
                const stream = fs.createReadStream(localPath);
                stream.on("error", (streamErr) => {
                    console.error("[download] Local stream error:", streamErr);
                    if (!res.headersSent) {
                        res.status(500).json({ message: "Could not read file" });
                    }
                });
                stream.pipe(res);
                return;
            } catch (fsErr) {
                if (fsErr.code === "ENOENT") {
                    return res.status(404).json({ message: "Uploaded file not found on server" });
                }
                throw fsErr;
            }
        }

        // 2. Fallback for legacy external HTTPS URLs stored before local-disk migration
        let parsedUrl;
        try {
            parsedUrl = new URL(fileUrl);
        } catch {
            return res.status(400).json({ message: "Not a valid upload path or URL" });
        }
        if (parsedUrl.protocol !== "https:" || isBlockedRemoteHost(parsedUrl.hostname)) {
            return res.status(400).json({ message: "Unsupported or blocked URL target" });
        }

        await pipeRemoteFile(parsedUrl.toString(), res, safeFilename, disposition);
    } catch (err) {
        console.error("[download] Route error:", err);
        if (!res.headersSent) {
            res.status(502).json({ message: "Failed to retrieve requested file", detail: err.message });
        }
    }
});

const handleUpload = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: "No file uploaded" });
        }

        if (!isAllowedUploadFile(req.file)) {
            return res.status(400).json({ message: "Unsupported file type." });
        }

        const limitError = getUploadLimitError(req.file);
        if (limitError) {
            return res.status(413).json({ message: limitError });
        }

        const saved = await saveBufferToLocalDisk(req.file.buffer, {
            filename: req.file.originalname || "file",
            mimetype: req.file.mimetype,
        });

        res.status(201).json({
            url: saved.url,
            filename: saved.filename,
            resourceType: classifyUploadFile(req.file),
        });
    } catch (err) {
        console.error("[upload] Local storage save error:", err);
        res.status(500).json({ message: "File upload failed", error: err.message });
    }
};

/**
 * POST /api/upload
 * Expects multipart form data with a 'file' field
 */
router.post("/", authenticateToken, requireRole(["CONTENT_MANAGER"]), (req, res) => {
    upload.single("file")(req, res, (err) => {
        if (err instanceof multer.MulterError) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(413).json({
                    message: `File is too large. Maximum allowed size is ${UPLOAD_LIMITS_MB.video} MB for videos and lower limits for other types.`,
                });
            }
            return res.status(400).json({ message: err.message });
        }
        if (err) {
            return res.status(500).json({ message: "File upload failed", error: err.message });
        }
        handleUpload(req, res);
    });
});

export default router;
