import { Router } from "express";
import { prisma } from "../../prisma.js";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { getAttempt } from "./controllers.js";

const router = Router();

router.get("/:quizId", authenticateToken, async (req, res) => {
    try {
        const quiz = await prisma.quiz.findUnique({
            where: { id: req.params.quizId },
            include: {
                questions: {
                    orderBy: { order: "asc" },
                    include: { options: { orderBy: { order: "asc" } } }
                }
            }
        });

        if (!quiz) return res.status(404).json({ message: "Quiz not found" });

        const safe = {
            ...quiz,
            questions: quiz.questions.map(q => ({
                ...q,
                options: q.options.map(({ isCorrect, ...o }) => o)
            }))
        };

        res.json(safe);
    } catch (err) {
        res.status(500).json({ message: "Server error", error: err.message });
    }
});

router.post("/:quizId/submit", authenticateToken, async (req, res) => {
    const { answers } = req.body;
    if (!Array.isArray(answers)) {
        return res.status(400).json({ message: "Answers must be an array" });
    }
    try {
        const questions = await prisma.question.findMany({
            where: { quizId: req.params.quizId },
            include: { options: true }
        });

        const quiz = await prisma.quiz.findUnique({ where: { id: req.params.quizId } });
        if (!quiz) return res.status(404).json({ message: "Quiz not found" });
        if (questions.length === 0) {
            return res.status(400).json({ message: "Cannot submit a quiz without questions" });
        }

        let score = 0;
        const maxScore = questions.length;
        const processedAnswers = [];
        const answerByQuestionId = new Map();
        for (const ans of answers) {
            if (ans && typeof ans.questionId === "string") {
                answerByQuestionId.set(ans.questionId, ans);
            }
        }

        for (const q of questions) {
            const ans = answerByQuestionId.get(q.id) || {};
            const optionIdSet = new Set(q.options.map(o => o.id));
            const safeSelectedOptionId =
                ans.selectedOptionId && optionIdSet.has(ans.selectedOptionId)
                    ? ans.selectedOptionId
                    : null;
            const rawText = typeof ans.textResponse === "string" ? ans.textResponse : "";
            let persistedText = typeof ans.textResponse === "string" ? ans.textResponse : null;

            const correctOpts = q.options.filter(o => o.isCorrect);
            let isCorrect = false;

            switch (q.type) {
                case "SINGLE_CHOICE":
                case "COLOR_MATCH":
                case "TRUE_FALSE": {
                    const correctId = correctOpts[0]?.id;
                    isCorrect = Boolean(correctId) && safeSelectedOptionId === correctId;
                    break;
                }
                case "MATCHING": {
                    const correctPairs = {};
                    for (const opt of q.options) {
                        const ans_ = opt.imageUrl?.startsWith("match::") ? opt.imageUrl.replace("match::", "") : "";
                        if (ans_) correctPairs[opt.id] = ans_.toLowerCase().trim();
                    }
                    try {
                        const submitted =
                            typeof ans.textResponse === "string"
                                ? JSON.parse(ans.textResponse)
                                : ans.textResponse && typeof ans.textResponse === "object" && !Array.isArray(ans.textResponse)
                                    ? ans.textResponse
                                    : null;
                        if (submitted && typeof submitted === "object" && !Array.isArray(submitted)) {
                            const expectedKeys = Object.keys(correctPairs);
                            let allCorrect = expectedKeys.length > 0 && Object.keys(submitted).length === expectedKeys.length;
                            for (const [leftId, rightId] of Object.entries(submitted)) {
                                if (!correctPairs[leftId]) { allCorrect = false; break; }
                                const rightOpt = q.options.find(o => o.id === rightId);
                                if (!rightOpt) { allCorrect = false; break; }
                                const rightText = (rightOpt.imageUrl?.startsWith("match::") ? rightOpt.imageUrl.replace("match::", "") : rightOpt.text || "").toLowerCase().trim();
                                if (correctPairs[leftId] !== rightText) { allCorrect = false; break; }
                            }
                            isCorrect = allCorrect;
                            persistedText = JSON.stringify(submitted);
                        }
                    } catch {
                        isCorrect = false;
                    }
                    break;
                }
                case "MULTIPLE_CHOICE": {
                    const correctIds = correctOpts.map(o => o.id).sort();
                    const selected = Array.isArray(ans.selectedOptionIds)
                        ? [...new Set(ans.selectedOptionIds.filter(id => optionIdSet.has(id)))].sort()
                        : [];
                    isCorrect = correctIds.length > 0 && JSON.stringify(correctIds) === JSON.stringify(selected);
                    if (!persistedText && selected.length > 0) {
                        persistedText = JSON.stringify(selected);
                    }
                    break;
                }
                case "WORD_ORDER": {
                    const expected = correctOpts[0]?.text?.toUpperCase() || "";
                    isCorrect = Boolean(expected) && rawText.toUpperCase() === expected;
                    break;
                }
                case "FILL_IN_BLANK": {
                    const acceptable = correctOpts.map(o => o.text.toLowerCase().trim()).filter(Boolean);
                    isCorrect = acceptable.length > 0 && acceptable.includes(rawText.toLowerCase().trim());
                    break;
                }
                case "DRAG_AND_DROP": {
                    const expectedText = correctOpts[0]?.text;
                    if (expectedText) {
                        try {
                            const expected = JSON.parse(expectedText);
                            const submitted = typeof ans.textResponse === "string" ? JSON.parse(ans.textResponse) : ans.textResponse;
                            isCorrect = JSON.stringify(expected) === JSON.stringify(submitted);
                        } catch {
                            isCorrect = rawText.toUpperCase() === expectedText.toUpperCase();
                        }
                    }
                    break;
                }
                default: {
                    const correctId = correctOpts[0]?.id;
                    isCorrect = Boolean(correctId) && safeSelectedOptionId === correctId;
                }
            }

            if (isCorrect) score++;

            processedAnswers.push({
                questionId: q.id,
                selectedOptionId: safeSelectedOptionId,
                textResponse: persistedText,
                isCorrect
            });
        }

        const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
        const passed = percentage >= quiz.passingScore;

        // Use transaction to prevent race condition duplicates on rapid double-tap submissions
        const attempt = await prisma.$transaction(async (tx) => {
            const existingAttempt = await tx.quizAttempt.findFirst({
                where: { studentId: req.user.id, quizId: req.params.quizId }
            });
            if (existingAttempt) {
                const dupErr = new Error("ALREADY_SUBMITTED");
                dupErr.attemptId = existingAttempt.id;
                throw dupErr;
            }

            return tx.quizAttempt.create({
                data: {
                    studentId: req.user.id,
                    quizId: req.params.quizId,
                    score,
                    maxScore,
                    correctAnswers: score,
                    passed,
                    startedAt: new Date(),
                    submittedAt: new Date(),
                    answers: { create: processedAnswers }
                },
                include: { answers: true }
            });
        });

        res.json({
            ...attempt,
            percentage,
            correctAnswers: score,
            incorrectAnswers: maxScore - score,
            passingScore: quiz.passingScore,
            passed
        });
    } catch (err) {
        if (err.message === "ALREADY_SUBMITTED") {
            return res.status(400).json({
                message: "You have already submitted this quiz. Only one attempt is allowed.",
                attemptId: err.attemptId
            });
        }
        console.error("Quiz submission error:", err);
        res.status(500).json({ message: "Server error submitting quiz" });
    }
});

router.get("/topic/:topicId", authenticateToken, async (req, res) => {
    try {
        const quiz = await prisma.quiz.findFirst({
            where: { topicId: req.params.topicId, quizType: "QUIZ" },
            include: {
                questions: {
                    orderBy: { order: "asc" },
                    include: { options: { orderBy: { order: "asc" } } }
                }
            }
        });

        if (!quiz) return res.status(404).json({ message: "No quiz for this topic" });

        const safe = {
            ...quiz,
            questions: quiz.questions.map(q => ({
                ...q,
                options: q.options.map(({ isCorrect, ...o }) => o)
            }))
        };

        res.json(safe);
    } catch (err) {
        res.status(500).json({ message: "Server error", error: err.message });
    }
});

router.get("/attempts/:id", authenticateToken, getAttempt);

export default router;
