import { Router } from "express";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { redeemActivationKey } from "./redeemController.js";
import {
    getStudentSubjectTopics,
    getStudentFilteredQuestions,
} from "./topicFilterController.js";
import {
    startCustomExam,
    submitCustomExam,
    getCustomExamHistory,
    getCustomExamAttempt,
    saveCustomExamProgress,
    pauseCustomExam,
    resumeCustomExam,
    retakeCustomExam,
} from "./customExamController.js";

const router = Router();

router.use(authenticateToken);
router.use(requireRole(["STUDENT"]));

router.post("/redeem-key", redeemActivationKey);
router.get("/subjects/:subjectId/topics", getStudentSubjectTopics);
router.get("/questions", getStudentFilteredQuestions);
router.post("/custom-exams/start", startCustomExam);
router.get("/custom-exams/history", getCustomExamHistory);
router.get("/custom-exams/:attemptId", getCustomExamAttempt);
router.put("/custom-exams/:attemptId/save-progress", saveCustomExamProgress);
router.post("/custom-exams/:attemptId/pause", pauseCustomExam);
router.post("/custom-exams/:attemptId/resume", resumeCustomExam);
router.post("/custom-exams/:attemptId/retake", retakeCustomExam);
router.post("/custom-exams/:attemptId/submit", submitCustomExam);

export default router;
