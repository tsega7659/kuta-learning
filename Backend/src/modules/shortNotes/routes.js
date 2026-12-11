import { Router } from "express";
import {
    getShortNoteTopics,
    createShortNoteTopic,
    getShortNoteRecommendations,
    getFilteredShortNotes,
    getShortNotesPricing,
    createShortNotesPurchase,
    getStudentShortNotesPurchases,
    getShortNotesSubjects,
    getSubjectNoteDetails,
    getChapterDetail,
    updateChapterReadProgress,
    downloadChapterPdf,
    createNoteChapter,
    createShortNote,
    updateNoteChapter,
    deleteNoteChapter,
    updateShortNote,
    deleteShortNote
} from "./controllers.js";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";

const router = Router();

router.get("/topics", authenticateToken, requireRole(["CONTENT_MANAGER"]), getShortNoteTopics);
router.post("/topics", authenticateToken, requireRole(["CONTENT_MANAGER"]), createShortNoteTopic);
router.get(
    "/recommendations",
    authenticateToken,
    requireRole(["STUDENT"]),
    getShortNoteRecommendations
);

// Student routes
router.get("/notes", authenticateToken, getFilteredShortNotes);
router.get("/pricing", authenticateToken, requireRole(["STUDENT"]), getShortNotesPricing);
router.get("/purchases", authenticateToken, requireRole(["STUDENT"]), getStudentShortNotesPurchases);
router.post("/purchases", authenticateToken, requireRole(["STUDENT"]), createShortNotesPurchase);
router.get("/subjects", authenticateToken, getShortNotesSubjects);
router.get("/subjects/:subjectId", authenticateToken, getSubjectNoteDetails);
router.get("/chapters/:chapterId", authenticateToken, getChapterDetail);
router.post("/chapters/:chapterId/progress", authenticateToken, updateChapterReadProgress);
router.get("/chapters/:chapterId/download", authenticateToken, downloadChapterPdf);

// Content Manager CRUD
router.post("/chapters", authenticateToken, requireRole(["CONTENT_MANAGER"]), createNoteChapter);
router.put("/chapters/:chapterId", authenticateToken, requireRole(["CONTENT_MANAGER"]), updateNoteChapter);
router.delete("/chapters/:chapterId", authenticateToken, requireRole(["CONTENT_MANAGER"]), deleteNoteChapter);
router.post("/chapters/:chapterId/notes", authenticateToken, requireRole(["CONTENT_MANAGER"]), createShortNote);
router.put("/notes/:noteId", authenticateToken, requireRole(["CONTENT_MANAGER"]), updateShortNote);
router.delete("/notes/:noteId", authenticateToken, requireRole(["CONTENT_MANAGER"]), deleteShortNote);

export default router;
