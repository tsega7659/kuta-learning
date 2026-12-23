import express from "express";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import {
    getPracticeTopics,
    startPracticeModule,
    getPracticeAttempt,
    submitPracticeAttempt,
    getRandomQuestion,
    verifyRandomQuestion,
    getPreviewQuestions
} from "./controllers.js";

const router = express.Router();

router.use(authenticateToken);

router.get("/random-question", getRandomQuestion);
router.post("/random-question/verify", verifyRandomQuestion);

router.get("/topics", getPracticeTopics);
router.post("/topics/:topicId/start", startPracticeModule);
router.get("/attempts/:attemptId", getPracticeAttempt);
router.post("/attempts/:attemptId/submit", submitPracticeAttempt);
router.post("/preview", requireRole(["CONTENT_MANAGER"]), getPreviewQuestions);

export default router;
