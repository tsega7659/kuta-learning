import express from "express";
import cors from "cors";
import morgan from "morgan";
import dotenv from "dotenv";
import compression from "compression";


dotenv.config();

const app = express();
app.set("trust proxy", 1);
app.use(compression());

const allowedOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(",").map((origin) => origin.trim())
    : ["http://localhost:5173", "http://localhost:62428", "http://localhost:5174", "http://localhost:5175", "https://kuta-learning.vercel.app"];

app.use(
    cors({
        origin: allowedOrigins,
        credentials: true,
    })
);

app.use(
    express.json({
        verify: (req, _res, buf) => {
            req.rawBody = buf;
        },
    })
);
app.use(morgan("dev"));

const nationalExamImportPaths = new Set([
    "/api/national-exams/import",
    "/api/v1/exams/import",
]);

app.use((req, res, next) => {
    if (req.method === "POST" && nationalExamImportPaths.has(req.path)) {
        console.info("[national-exam-import] Request reached backend", {
            method: req.method,
            path: req.originalUrl,
            origin: req.get("origin") || null,
            contentType: req.get("content-type") || null,
            contentLength: req.get("content-length") || null,
        });
        res.on("finish", () => {
            console.info("[national-exam-import] Backend response sent", {
                method: req.method,
                path: req.originalUrl,
                status: res.statusCode,
            });
        });
    }
    next();
});

// Simple health‑check
app.get("/", (req, res) => res.send("🚀 Backend is alive"));
app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// ----- ROUTE IMPORTS -------------------------------------------------
import authRoutes from "./modules/auth/routes.js";
import courseRoutes from "./modules/courses/routes.js";
import progressRoutes from "./modules/progress/routes.js";
import studentRoutes from "./modules/students/routes.js";
import flatLessonRoutes from "./modules/lessons/flatRoutes.js";
import uploadRoutes from "./modules/upload/routes.js";
import quizFlatRoutes from "./modules/quizzes/flatRoutes.js";
import practiceRoutes from "./modules/practice/routes.js";
import nationalExamRoutes from "./modules/nationalExams/routes.js";
import nationalExamImportRoutes from "./modules/nationalExams/importRoutes.js";
import shortNotesRoutes from "./modules/shortNotes/routes.js";
import bookmarkRoutes from "./modules/bookmarks/routes.js";
import paymentsRoutes from "./modules/payments/routes.js";
import superAdminRoutes from "./modules/superAdmin/routes.js";
import studentRedeemRoutes from "./modules/students/redeemRoutes.js";
import { getAttempt } from "./modules/quizzes/controllers.js";
import { authenticateToken } from "./middlewares/authenticateToken.js";
import { ensureUploadsDir } from "./services/localStorageService.js";

// Serve the local uploads directory publicly so clients and Nginx/Express can access `/uploads/<filename>`
const uploadsDir = ensureUploadsDir();
app.use("/uploads", express.static(uploadsDir));

app.use("/api/auth", authRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/progress", progressRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/lessons", flatLessonRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/quizzes", quizFlatRoutes);
app.use("/api/practice", practiceRoutes);
app.use("/api/national-exams", nationalExamRoutes);
app.use("/api/national-exams", nationalExamImportRoutes);
app.use("/api/v1/exams", nationalExamImportRoutes);
app.use("/api/short-notes", shortNotesRoutes);
app.use("/api/bookmarks", bookmarkRoutes);
app.use("/api/payments", paymentsRoutes);
app.use("/api/super-admin", superAdminRoutes);
app.use("/api/student", studentRedeemRoutes);
app.get("/api/quiz-attempts/:id", authenticateToken, getAttempt);
// ---------------------------------------------------------------------

app.use((req, res, next) => {
    if (req.method === "POST" && nationalExamImportPaths.has(req.path)) {
        console.error("[national-exam-import] No import route matched the request", {
            method: req.method,
            path: req.originalUrl,
        });
    }
    next();
});

// Global error handler (maps common Prisma & JSON errors cleanly instead of raw 500s)
app.use((err, req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return res.status(400).json({ message: "Invalid JSON request body" });
    }
    if (err?.code === "P2002") {
        return res.status(409).json({ message: "A record with this unique value already exists" });
    }
    if (err?.code === "P2003") {
        return res.status(400).json({ message: "Referenced record does not exist" });
    }
    if (err?.code === "P2025") {
        return res.status(404).json({ message: "Record not found" });
    }
    if (err?.name === "PrismaClientValidationError") {
        return res.status(400).json({ message: "Invalid request parameters" });
    }
    console.error("[unhandled-error]", req.method, req.originalUrl, err);
    if (res.headersSent) return;
    res.status(err?.status || 500).json({ message: err?.message || "Internal server error" });
});

export default app;
