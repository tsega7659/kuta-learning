import { Router } from "express";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { redeemActivationKey } from "./redeemController.js";
import {
    getStudentSubjectTopics,
    getStudentFilteredQuestions,
} from "./topicFilterController.js";

const router = Router();

router.use(authenticateToken);
router.use(requireRole(["STUDENT"]));

router.post("/redeem-key", redeemActivationKey);
router.get("/subjects/:subjectId/topics", getStudentSubjectTopics);
router.get("/questions", getStudentFilteredQuestions);

export default router;
