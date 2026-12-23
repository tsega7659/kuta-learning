import { prisma } from "../../prisma.js";
import {
    buildAccessibleQuestionWhere,
    parsePagination,
    parseYearsFilter,
} from "./topicFilterController.js";

const shuffleArray = (items) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

const sanitizeQuestionForStudent = (q) => ({
    id: q.id,
    examId: q.examId,
    topicId: q.topicId,
    topic: q.topic || null,
    exam: q.exam
        ? {
              id: q.exam.id,
              title: q.exam.title,
              year: q.exam.year,
              gradeLevel: q.exam.gradeLevel,
              subjectId: q.exam.subjectId,
          }
        : null,
    type: q.type,
    text: q.text,
    resourceUrl: q.resourceUrl,
    order: q.order,
    options: (q.options || []).map(({ isCorrect: _ignored, ...opt }) => opt),
});

// ── POST /api/student/custom-exams/start ──────────────────────────────────────
export const startCustomExam = async (req, res) => {
    try {
        const studentId = req.user.id;
        const {
            subjectId,
            topicId = null,
            year: rawYear = null,
            years: rawYears = null,
            gradeLevel: rawGrade = null,
            gradeId = null,
            page: rawPage = 1,
            limit: rawLimit = 10,
            shuffle = false,
            durationMinutes: rawDuration = null,
            passingScore: rawPassingScore = 50,
            title = null,
        } = req.body || {};

        const gradeLevel =
            rawGrade !== null && rawGrade !== undefined && rawGrade !== ""
                ? Number(rawGrade)
                : gradeId !== null && gradeId !== undefined && gradeId !== ""
                  ? Number(gradeId)
                  : null;

        if (gradeLevel !== null && !Number.isInteger(gradeLevel)) {
            return res.status(400).json({ message: "gradeLevel must be a valid integer" });
        }

        const { years, error: yearsError } = parseYearsFilter(rawYear, rawYears);
        if (yearsError) {
            return res.status(400).json({ message: yearsError });
        }

        const pagination = parsePagination(rawPage, rawLimit, {
            defaultLimit: 10,
            maxLimit: 200,
        });
        if (pagination.error) {
            return res.status(400).json({ message: pagination.error });
        }

        if (!subjectId) {
            return res.status(400).json({ message: "subjectId is required" });
        }
        if (!topicId && !years) {
            return res.status(400).json({ message: "Provide at least topicId, year, or years" });
        }

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId },
            select: { id: true, name: true, code: true },
        });
        if (!subject) {
            return res.status(404).json({ message: "Exam subject not found" });
        }

        const { accessibleWhere, lockedExamsCount } = await buildAccessibleQuestionWhere({
            studentId,
            subjectId,
            gradeLevel,
            topicId: topicId || null,
            years,
        });

        if (!accessibleWhere) {
            if (lockedExamsCount > 0) {
                return res.status(403).json({
                    message: "Purchase the required exams or bundle to start this custom exam.",
                    isPurchaseRequired: true,
                    lockedExamsCount,
                });
            }
            return res.status(404).json({
                message: "No questions match the selected filters.",
            });
        }

        const questionInclude = {
            topic: { select: { id: true, name: true } },
            exam: {
                select: {
                    id: true,
                    title: true,
                    year: true,
                    gradeLevel: true,
                    subjectId: true,
                    isPremium: true,
                },
            },
            options: {
                orderBy: { order: "asc" },
                select: {
                    id: true,
                    text: true,
                    isCorrect: true,
                    imageUrl: true,
                    order: true,
                },
            },
        };

        let totalMatchingQuestions = 0;
        let selectedQuestions = [];

        if (shuffle) {
            const matchingIds = await prisma.examQuestion.findMany({
                where: accessibleWhere,
                select: { id: true },
            });
            totalMatchingQuestions = matchingIds.length;
            const shuffledIds = shuffleArray(matchingIds.map((q) => q.id)).slice(
                pagination.skip,
                pagination.skip + pagination.limit
            );
            if (shuffledIds.length > 0) {
                const fetched = await prisma.examQuestion.findMany({
                    where: { id: { in: shuffledIds } },
                    include: questionInclude,
                });
                const byId = new Map(fetched.map((q) => [q.id, q]));
                selectedQuestions = shuffledIds.map((id) => byId.get(id)).filter(Boolean);
            }
        } else {
            const [count, fetched] = await Promise.all([
                prisma.examQuestion.count({ where: accessibleWhere }),
                prisma.examQuestion.findMany({
                    where: accessibleWhere,
                    orderBy: [{ exam: { year: "desc" } }, { order: "asc" }],
                    skip: pagination.skip,
                    take: pagination.limit,
                    include: questionInclude,
                }),
            ]);
            totalMatchingQuestions = count;
            selectedQuestions = fetched;
        }

        if (totalMatchingQuestions === 0) {
            if (lockedExamsCount > 0) {
                return res.status(403).json({
                    message: "Purchase the required exams or bundle to start this custom exam.",
                    isPurchaseRequired: true,
                    lockedExamsCount,
                });
            }
            return res.status(404).json({
                message: "No questions match the selected filters.",
            });
        }

        if (selectedQuestions.length === 0) {
            return res.status(404).json({
                message: "No questions found for the requested page.",
                pagination: {
                    page: pagination.page,
                    limit: pagination.limit,
                    totalCount: totalMatchingQuestions,
                    totalPages: Math.ceil(totalMatchingQuestions / pagination.limit),
                    hasMore: false,
                },
            });
        }

        const parsedDuration = rawDuration ? Number(rawDuration) : null;
        const validDuration =
            Number.isInteger(parsedDuration) && parsedDuration > 0 ? parsedDuration : null;
        const parsedPassingScore = Number.isFinite(Number(rawPassingScore))
            ? Math.min(100, Math.max(0, Math.round(Number(rawPassingScore))))
            : 50;

        const topicRecord = topicId
            ? await prisma.examTopic.findUnique({
                  where: { id: topicId },
                  select: { id: true, name: true },
              })
            : null;

        const singleYear = years && years.length === 1 ? years[0] : null;
        const yearsLabel = years && years.length > 0 ? years.join(", ") : null;

        const generatedTitle =
            (typeof title === "string" && title.trim()) ||
            [
                subject.name,
                topicRecord?.name || null,
                yearsLabel,
                gradeLevel ? `Grade ${gradeLevel}` : null,
            ]
                .filter(Boolean)
                .join(" · ");

        const attempt = await prisma.customExamAttempt.create({
            data: {
                studentId,
                subjectId,
                gradeLevel: Number.isInteger(gradeLevel) ? gradeLevel : null,
                topicId: topicRecord?.id || null,
                year: singleYear,
                title: generatedTitle,
                questionIds: selectedQuestions.map((q) => q.id),
                status: "IN_PROGRESS",
                maxScore: selectedQuestions.length,
                passingScore: parsedPassingScore,
                durationMinutes: validDuration,
                timeRemainingSeconds: validDuration ? validDuration * 60 : null,
                startedAt: new Date(),
            },
        });

        const totalPages = Math.ceil(totalMatchingQuestions / pagination.limit);

        res.status(201).json({
            attemptId: attempt.id,
            status: attempt.status,
            title: attempt.title,
            filters: {
                subjectId,
                topicId: topicRecord?.id || null,
                year: singleYear,
                years: years || [],
                gradeLevel: attempt.gradeLevel,
            },
            pagination: {
                page: pagination.page,
                limit: pagination.limit,
                totalCount: totalMatchingQuestions,
                totalPages,
                hasMore: pagination.page < totalPages,
            },
            subject,
            topic: topicRecord,
            totalQuestions: selectedQuestions.length,
            lockedExamsCount,
            durationMinutes: attempt.durationMinutes,
            timeRemainingSeconds: attempt.timeRemainingSeconds,
            passingScore: attempt.passingScore,
            questions: selectedQuestions.map(sanitizeQuestionForStudent),
        });
    } catch (err) {
        console.error("Start custom exam error:", err);
        res.status(500).json({ message: "Failed to start custom exam" });
    }
};

// ── POST /api/student/custom-exams/:attemptId/submit ──────────────────────────
export const submitCustomExam = async (req, res) => {
    try {
        const studentId = req.user.id;
        const { attemptId } = req.params;
        const { answers = [], timeRemainingSeconds } = req.body || {};

        const attempt = await prisma.customExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                subject: { select: { id: true, name: true, code: true } },
                topic: { select: { id: true, name: true } },
            },
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Custom exam attempt not found" });
        }
        if (attempt.status === "SUBMITTED") {
            return res.status(409).json({
                message: "This custom exam has already been submitted",
                attemptId: attempt.id,
            });
        }

        const questions = await prisma.examQuestion.findMany({
            where: { id: { in: attempt.questionIds } },
            include: {
                options: { orderBy: { order: "asc" } },
                exam: { select: { id: true, title: true, year: true } },
                topic: { select: { id: true, name: true } },
            },
        });

        const questionMap = new Map(questions.map((q) => [q.id, q]));
        const orderedQuestions = attempt.questionIds
            .map((id) => questionMap.get(id))
            .filter(Boolean);

        if (orderedQuestions.length === 0) {
            return res.status(400).json({ message: "Custom exam has no valid questions left to grade" });
        }

        const submittedMap = new Map();
        if (Array.isArray(answers)) {
            for (const item of answers) {
                if (item?.questionId) submittedMap.set(item.questionId, item);
            }
        }

        let score = 0;
        const processedAnswers = [];
        const review = [];

        for (const q of orderedQuestions) {
            const userAns = submittedMap.get(q.id);
            const optionIdSet = new Set(q.options.map((o) => o.id));
            if (userAns?.selectedOptionId && !optionIdSet.has(userAns.selectedOptionId)) {
                return res.status(400).json({
                    message: "Answers include an invalid selectedOptionId for the question",
                });
            }
            const safeSelectedOptionId =
                userAns?.selectedOptionId && optionIdSet.has(userAns.selectedOptionId)
                    ? userAns.selectedOptionId
                    : null;
            const rawText = typeof userAns?.textResponse === "string" ? userAns.textResponse : null;
            const correctOption = q.options.find((o) => o.isCorrect);
            let isCorrect = false;

            if (safeSelectedOptionId) {
                isCorrect = correctOption ? safeSelectedOptionId === correctOption.id : false;
            } else if (rawText && correctOption) {
                isCorrect =
                    rawText.trim().toLowerCase() ===
                    correctOption.text.trim().toLowerCase();
            }

            if (isCorrect) score += 1;

            processedAnswers.push({
                attemptId,
                questionId: q.id,
                selectedOptionId: safeSelectedOptionId,
                textResponse: rawText,
                isCorrect,
            });

            review.push({
                questionId: q.id,
                text: q.text,
                resourceUrl: q.resourceUrl,
                topicId: q.topicId,
                topic: q.topic,
                exam: q.exam,
                selectedOptionId: safeSelectedOptionId,
                textResponse: rawText,
                isCorrect,
                correctOptionIds: q.options.filter((o) => o.isCorrect).map((o) => o.id),
                explanation: q.explanation || null,
                explanationImageUrl: q.explanationImageUrl || null,
                options: q.options,
            });
        }

        const maxScore = orderedQuestions.length;
        const incorrectAnswers = maxScore - score;
        const accuracyPercentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
        const passed = accuracyPercentage >= (attempt.passingScore || 50);

        const parsedRemaining =
            timeRemainingSeconds !== undefined && timeRemainingSeconds !== null
                ? Math.max(0, Math.floor(Number(timeRemainingSeconds)))
                : attempt.timeRemainingSeconds;

        const updatedAttempt = await prisma.$transaction(async (tx) => {
            await tx.customExamAnswer.deleteMany({ where: { attemptId } });
            await tx.customExamAnswer.createMany({ data: processedAnswers });
            return tx.customExamAttempt.update({
                where: { id: attemptId },
                data: {
                    status: "SUBMITTED",
                    score,
                    maxScore,
                    correctAnswers: score,
                    incorrectAnswers,
                    accuracyPercentage,
                    passed,
                    timeRemainingSeconds: Number.isFinite(parsedRemaining) ? parsedRemaining : null,
                    submittedAt: new Date(),
                },
            });
        });

        res.json({
            attemptId: updatedAttempt.id,
            status: updatedAttempt.status,
            title: updatedAttempt.title,
            subject: attempt.subject,
            topic: attempt.topic,
            topicId: attempt.topicId,
            year: attempt.year,
            gradeLevel: attempt.gradeLevel,
            score,
            maxScore,
            correctAnswers: score,
            incorrectAnswers,
            accuracyPercentage,
            passed,
            passingScore: updatedAttempt.passingScore,
            submittedAt: updatedAttempt.submittedAt,
            review,
        });
    } catch (err) {
        console.error("Submit custom exam error:", err);
        res.status(500).json({ message: "Failed to submit custom exam" });
    }
};

// ── GET /api/student/custom-exams/history ─────────────────────────────────────
export const getCustomExamHistory = async (req, res) => {
    try {
        const studentId = req.user.id;
        const { subjectId, topicId, gradeLevel, status, limit = 50 } = req.query;
        const take = Math.min(100, Math.max(1, Number(limit) || 50));

        const attempts = await prisma.customExamAttempt.findMany({
            where: {
                studentId,
                ...(subjectId ? { subjectId } : {}),
                ...(topicId ? { topicId } : {}),
                ...(gradeLevel ? { gradeLevel: Number(gradeLevel) } : {}),
                ...(status ? { status: String(status).toUpperCase() } : {}),
            },
            orderBy: { createdAt: "desc" },
            take,
            include: {
                subject: { select: { id: true, name: true, code: true } },
                topic: { select: { id: true, name: true } },
            },
        });

        res.json({
            totalCount: attempts.length,
            attempts: attempts.map((a) => ({
                id: a.id,
                title: a.title,
                subjectId: a.subjectId,
                subject: a.subject,
                topicId: a.topicId,
                topic: a.topic,
                year: a.year,
                gradeLevel: a.gradeLevel,
                status: a.status,
                totalQuestions: a.maxScore,
                score: a.score,
                maxScore: a.maxScore,
                correctAnswers: a.correctAnswers,
                incorrectAnswers: a.incorrectAnswers,
                accuracyPercentage: a.accuracyPercentage,
                passed: a.passed,
                startedAt: a.startedAt,
                submittedAt: a.submittedAt,
            })),
        });
    } catch (err) {
        console.error("Get custom exam history error:", err);
        res.status(500).json({ message: "Failed to load custom exam history" });
    }
};

// ── GET /api/student/custom-exams/:attemptId ──────────────────────────────────
export const getCustomExamAttempt = async (req, res) => {
    try {
        const studentId = req.user.id;
        const { attemptId } = req.params;

        const attempt = await prisma.customExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                subject: { select: { id: true, name: true, code: true } },
                topic: { select: { id: true, name: true } },
                answers: true,
            },
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Custom exam attempt not found" });
        }

        const questions = await prisma.examQuestion.findMany({
            where: { id: { in: attempt.questionIds } },
            include: {
                options: { orderBy: { order: "asc" } },
                exam: { select: { id: true, title: true, year: true } },
                topic: { select: { id: true, name: true } },
            },
        });

        const questionMap = new Map(questions.map((q) => [q.id, q]));
        const orderedQuestions = attempt.questionIds
            .map((id) => questionMap.get(id))
            .filter(Boolean);
        const answerByQuestionId = new Map(attempt.answers.map((a) => [a.questionId, a]));

        const isSubmitted = attempt.status === "SUBMITTED";
        res.json({
            attemptId: attempt.id,
            status: attempt.status,
            title: attempt.title,
            subject: attempt.subject,
            topic: attempt.topic,
            topicId: attempt.topicId,
            year: attempt.year,
            gradeLevel: attempt.gradeLevel,
            score: attempt.score,
            maxScore: attempt.maxScore,
            correctAnswers: attempt.correctAnswers,
            incorrectAnswers: attempt.incorrectAnswers,
            accuracyPercentage: attempt.accuracyPercentage,
            passed: attempt.passed,
            durationMinutes: attempt.durationMinutes,
            timeRemainingSeconds: attempt.timeRemainingSeconds,
            startedAt: attempt.startedAt,
            submittedAt: attempt.submittedAt,
            questions: orderedQuestions.map((q) => {
                const ans = answerByQuestionId.get(q.id);
                if (!isSubmitted) {
                    return sanitizeQuestionForStudent(q);
                }
                return {
                    ...q,
                    studentAnswer: ans
                        ? {
                              selectedOptionId: ans.selectedOptionId,
                              textResponse: ans.textResponse,
                              isCorrect: ans.isCorrect,
                          }
                        : null,
                };
            }),
        });
    } catch (err) {
        console.error("Get custom exam attempt error:", err);
        res.status(500).json({ message: "Failed to load custom exam attempt" });
    }
};
