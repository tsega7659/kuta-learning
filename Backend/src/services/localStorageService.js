import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DEFAULT_UPLOADS_DIR = "/var/www/kuta-app/uploads";

const MIME_TO_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "application/pdf": ".pdf",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/wav": ".wav",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-powerpoint": ".ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "application/vnd.ms-excel": ".xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/epub+zip": ".epub",
};

/**
 * Returns the resolved directory path used for local file uploads.
 */
export const getUploadsDir = () =>
    path.resolve(process.env.UPLOADS_DIR || DEFAULT_UPLOADS_DIR);

/**
 * Ensures the uploads directory exists on disk and returns its path.
 */
export const ensureUploadsDir = () => {
    const dir = getUploadsDir();
    fs.mkdirSync(dir, { recursive: true });
    return dir;
};

/**
 * Builds a unique, filesystem-safe filename preserving a valid extension.
 */
export const buildSafeFilename = (originalname = "file", mimetype = "", prefix = "") => {
    const baseInput = path.basename(String(originalname || "file"));
    const rawExt = path.extname(baseInput).toLowerCase().replace(/[^.a-z0-9]/g, "");
    const ext = rawExt || MIME_TO_EXT[(mimetype || "").toLowerCase()] || "";
    const rawName = rawExt ? baseInput.slice(0, -rawExt.length) : baseInput;

    const sanitizedBase = rawName
        .normalize("NFKD")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 60) || "file";

    const safePrefix = prefix
        ? `${String(prefix).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)}-`
        : "";

    const uniqueTag = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    return `${safePrefix}${uniqueTag}-${sanitizedBase}${ext}`;
};

/**
 * Formats the public URL/path stored in PostgreSQL for a saved local file.
 */
export const toPublicUploadUrl = (filename) => {
    const basePrefix = (process.env.UPLOADS_BASE_URL || "").trim().replace(/\/+$/, "");
    const cleanName = path.basename(filename);
    return `${basePrefix}/uploads/${cleanName}`;
};

/**
 * Saves an uploaded file Buffer to local disk storage and returns its public path.
 */
export const saveBufferToLocalDisk = async (buffer, options = {}) => {
    const {
        filename = "file",
        mimetype = "",
        prefix = "",
    } = options;

    if (!Buffer.isBuffer(buffer)) {
        throw new Error("Invalid file buffer");
    }

    const uploadsDir = ensureUploadsDir();
    const safeFilename = buildSafeFilename(filename, mimetype, prefix);
    const destPath = path.join(uploadsDir, safeFilename);

    await fs.promises.writeFile(destPath, buffer);

    return {
        filename: safeFilename,
        path: destPath,
        url: toPublicUploadUrl(safeFilename),
    };
};

/**
 * Resolves a stored `/uploads/...` path or full URL pointing to `/uploads/...`
 * into an absolute path inside `getUploadsDir()`, guarding against path traversal.
 * Returns null for external URLs or invalid paths.
 */
export const resolveLocalUploadPath = (storedUrlOrPath) => {
    if (!storedUrlOrPath || typeof storedUrlOrPath !== "string") return null;

    let pathname = storedUrlOrPath.trim();
    if (!pathname) return null;

    if (/^https?:\/\//i.test(pathname)) {
        try {
            pathname = new URL(pathname).pathname;
        } catch {
            return null;
        }
    }

    pathname = pathname.split("?")[0].split("#")[0];
    if (!pathname.startsWith("/uploads/")) return null;

    let relativePart;
    try {
        relativePart = decodeURIComponent(pathname.slice("/uploads/".length));
    } catch {
        return null;
    }

    if (!relativePart || relativePart.includes("\0")) return null;

    const uploadsDir = getUploadsDir();
    const resolved = path.resolve(uploadsDir, relativePart);
    const dirWithSep = uploadsDir.endsWith(path.sep) ? uploadsDir : `${uploadsDir}${path.sep}`;

    if (!resolved.startsWith(dirWithSep)) {
        return null;
    }

    return resolved;
};

/**
 * Deletes a single local uploaded file if it exists inside the uploads directory.
 */
export const deleteLocalFile = async (storedUrlOrPath) => {
    const fullPath = resolveLocalUploadPath(storedUrlOrPath);
    if (!fullPath) return false;

    try {
        await fs.promises.unlink(fullPath);
        return true;
    } catch (err) {
        if (err.code !== "ENOENT") {
            console.warn("[local-storage] Failed to delete file:", fullPath, err.message);
        }
        return false;
    }
};

/**
 * Deletes multiple stored `/uploads/...` files safely (ignores null/external URLs).
 */
export const deleteLocalFiles = async (urlsOrPaths = []) => {
    const unique = [...new Set(urlsOrPaths.filter((item) => typeof item === "string" && item.trim()))];
    if (unique.length === 0) return;
    await Promise.allSettled(unique.map((item) => deleteLocalFile(item)));
};

/**
 * Extracts `/uploads/...` URLs or paths embedded inside markdown or text content.
 */
export const extractUploadUrlsFromText = (text = "") => {
    if (!text || typeof text !== "string") return [];
    const matches = text.match(/(?:https?:\/\/[^\s)"'<>]+)?\/uploads\/[^\s)"'<>]+/g) || [];
    return [...new Set(matches)];
};
