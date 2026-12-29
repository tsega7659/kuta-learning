import { Router } from "express";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import {
    getAnalyticsOverview,
    getPricingRules,
    upsertPricingRule,
    deletePricingRule,
    getExamPurchases,
    confirmExamPurchase,
    cancelExamPurchase,
    getSchools,
    createSchool,
    updateSchool,
    getLicenseBatches,
    getLicenseBatchDetails,
    generateLicenseBatch,
    revokeActivationKey,
    searchActivationKeys,
    replaceActivationKey,
    exportBatchCsv,
    emailBatchCsv,
    changeSuperAdminPassword,
    getDataEncoders,
    registerDataEncoder,
    resetEncoderPassword,
    deleteDataEncoder,
} from "./controllers.js";
import {
    getAlignmentExams,
    getTopics,
    createTopic,
    updateTopic,
    deleteTopic,
    getExamQuestionsForAlignment,
    assignQuestionTopic,
    bulkAssignQuestionTopic,
} from "./topicController.js";

const router = Router();

router.use(authenticateToken);
router.use(requireRole(["SUPER_ADMIN"]));

router.post("/change-password", changeSuperAdminPassword);
router.get("/analytics", getAnalyticsOverview);

// Data Encoders (CONTENT_MANAGER accounts)
router.get("/encoders", getDataEncoders);
router.post("/encoders", registerDataEncoder);
router.patch("/encoders/:id/reset-password", resetEncoderPassword);
router.delete("/encoders/:id", deleteDataEncoder);

router.get("/pricing", getPricingRules);
router.post("/pricing", upsertPricingRule);
router.delete("/pricing/:ruleId", deletePricingRule);
router.get("/exam-purchases", getExamPurchases);
router.post("/exam-purchases/:purchaseId/confirm", confirmExamPurchase);
router.post("/exam-purchases/:purchaseId/cancel", cancelExamPurchase);

router.get("/schools", getSchools);
router.post("/schools", createSchool);
router.patch("/schools/:id", updateSchool);

router.get("/licenses", getLicenseBatches);
router.get("/licenses/keys", searchActivationKeys);
router.get("/licenses/:batchId", getLicenseBatchDetails);
router.post("/licenses/generate", generateLicenseBatch);
router.patch("/licenses/keys/:keyId/revoke", revokeActivationKey);
router.post("/licenses/keys/:keyId/replace", replaceActivationKey);
router.get("/licenses/:batchId/export-csv", exportBatchCsv);
router.post("/licenses/:batchId/email-csv", emailBatchCsv);

// Phase 2: Exam-to-Topic Alignment
router.get("/alignment/exams", getAlignmentExams);
router.get("/topics", getTopics);
router.post("/topics", createTopic);
router.patch("/topics/:id", updateTopic);
router.delete("/topics/:id", deleteTopic);
router.get("/exams/:examId/questions", getExamQuestionsForAlignment);
router.patch("/questions/bulk-topic", bulkAssignQuestionTopic);
router.patch("/questions/:questionId/topic", assignQuestionTopic);

export default router;
