import {
    saveBufferToLocalDisk,
    deleteLocalFiles,
    extractUploadUrlsFromText,
} from "../../services/localStorageService.js";
import { prisma } from "../../prisma.js";
import {
    getExamAccessState,
} from "./accessService.js";
import {
    PurchaseError,
    createStudentPurchaseRequest,
    getExamBundleSummary,
    getExamYearsSummary,
} from "./purchaseService.js";

// Helper to determine student's effective grade and stream
const getStudentContext = async (req) => {
    let gradeLevel = req.query.gradeLevel ? parseInt(req.query.gradeLevel, 10) : null;
    let stream = req.query.stream ? req.query.stream.toUpperCase() : null;

    if (req.user && req.user.role === "STUDENT") {
        const profile = await prisma.studentProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (profile) {
            if (!gradeLevel) gradeLevel = profile.gradeLevel;
            if (!stream) stream = profile.stream;
        }
    }

    return { gradeLevel: gradeLevel || 12, stream: stream || "NATURAL" };
};

const getAttemptTimeRemaining = (attempt, now = Date.now()) => {
    const durationSeconds = (attempt.exam?.durationMinutes || 60) * 60;
    const timeRemainingSeconds = attempt.timeRemainingSeconds ?? durationSeconds;
    if (attempt.status === "PAUSED") return timeRemainingSeconds;

    const timerStartedAt = attempt.lastResumedAt || attempt.startedAt;
    if (!timerStartedAt) return timeRemainingSeconds;

    const elapsedSeconds = Math.max(
        0,
        Math.floor((now - new Date(timerStartedAt).getTime()) / 1000)
    );
    return timeRemainingSeconds - elapsedSeconds;
};

// ── GET /api/national-exams/subjects ──────────────────────────────────────────
// Returns subjects with progress for the student's grade and stream
export const getExamSubjects = async (req, res) => {
    try {
        const { gradeLevel, stream } = await getStudentContext(req);
        const studentId = req.user?.id;

        // Find subjects matching the grade level and stream
        const subjects = await prisma.examSubject.findMany({
            where: {
                gradeLevels: { has: gradeLevel },
                OR: [
                    { stream: null },
                    { stream: "COMMON" },
                    { stream: stream }
                ]
            },
            orderBy: { order: "asc" },
            include: {
                exams: {
                    where: {
                        gradeLevel: gradeLevel,
                        OR: [
                            { stream: null },
                            { stream: "COMMON" },
                            { stream: stream }
                        ]
                    },
                    include: {
                        questions: { select: { id: true } },
                        attempts: studentId ? {
                            where: { studentId },
                            select: { id: true, status: true, score: true, maxScore: true, accuracyPercentage: true, passed: true }
                        } : false
                    }
                }
            }
        });

        const formatted = subjects.map(sub => {
            const totalExams = sub.exams.length;
            const totalQuestions = sub.exams.reduce((sum, e) => sum + e.questions.length, 0);

            let completedExamsCount = 0;
            let totalCorrect = 0;
            let totalAttemptedQuestions = 0;

            if (studentId) {
                sub.exams.forEach(exam => {
                    const bestSubmittedAttempt = (exam.attempts || [])
                        .filter(a => a.status === "SUBMITTED")
                        .sort((a, b) => (b.accuracyPercentage || 0) - (a.accuracyPercentage || 0))[0];

                    if (bestSubmittedAttempt) {
                        completedExamsCount++;
                        totalCorrect += bestSubmittedAttempt.score;
                        totalAttemptedQuestions += bestSubmittedAttempt.maxScore;
                    }
                });
            }

            const progressPercentage = totalExams > 0
                ? Math.round((completedExamsCount / totalExams) * 100)
                : 0;

            return {
                id: sub.id,
                name: sub.name,
                code: sub.code,
                stream: sub.stream,
                description: sub.description,
                subcategories: sub.subcategories,
                icon: sub.icon,
                color: sub.color,
                order: sub.order,
                totalExams,
                totalQuestions,
                completedExams: completedExamsCount,
                progressPercentage,
            };
        });

        res.json(formatted);
    } catch (err) {
        console.error("Error in getExamSubjects:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/national-exams/dashboard ─────────────────────────────────────────
// Dashboard view: Banner (Active/Recent Exam) + Subject List with progress
export const getDashboardExamSimulator = async (req, res) => {
    try {
        const { gradeLevel, stream } = await getStudentContext(req);
        const studentId = req.user?.id;

        const profile = studentId ? await prisma.studentProfile.findUnique({
            where: { userId: studentId }
        }) : null;

        // Check for in-progress or recently taken exam attempt
        let bannerExam = null;
        if (studentId) {
            const inProgressAttempt = await prisma.nationalExamAttempt.findFirst({
                where: { studentId, status: { in: ["IN_PROGRESS", "PAUSED"] } },
                orderBy: { updatedAt: "desc" },
                include: {
                    exam: {
                        include: {
                            subject: { select: { name: true, color: true, icon: true } }
                        }
                    }
                }
            });

            if (inProgressAttempt) {
                bannerExam = {
                    attemptId: inProgressAttempt.id,
                    examId: inProgressAttempt.exam.id,
                    title: inProgressAttempt.exam.title,
                    subjectName: inProgressAttempt.exam.subject.name,
                    year: inProgressAttempt.exam.year,
                    status: inProgressAttempt.status,
                    action: "Resume Exam",
                    timeRemainingSeconds: Math.max(0, getAttemptTimeRemaining(inProgressAttempt)),
                };
            } else {
                // Find latest exam available in student's grade/stream
                const latestExam = await prisma.nationalExam.findFirst({
                    where: {
                        gradeLevel,
                        OR: [{ stream: null }, { stream: "COMMON" }, { stream }]
                    },
                    orderBy: { year: "desc" },
                    include: {
                        subject: { select: { name: true, color: true, icon: true } }
                    }
                });

                if (latestExam) {
                    bannerExam = {
                        attemptId: null,
                        examId: latestExam.id,
                        title: latestExam.title,
                        subjectName: latestExam.subject.name,
                        year: latestExam.year,
                        status: "NOT_STARTED",
                        action: "Start Exam",
                    };
                }
            }
        }

        // Fetch subjects
        const subjectsReq = { query: { gradeLevel, stream }, user: req.user };
        // We can call subject calculation logic
        const subjects = await prisma.examSubject.findMany({
            where: {
                gradeLevels: { has: gradeLevel },
                OR: [
                    { stream: null },
                    { stream: "COMMON" },
                    { stream: stream }
                ]
            },
            orderBy: { order: "asc" },
            include: {
                exams: {
                    where: {
                        gradeLevel: gradeLevel,
                        OR: [
                            { stream: null },
                            { stream: "COMMON" },
                            { stream: stream }
                        ]
                    },
                    include: {
                        questions: { select: { id: true } },
                        attempts: studentId ? {
                            where: { studentId },
                            orderBy: { createdAt: "desc" },
                            take: 1,
                            select: { status: true }
                        } : false
                    }
                }
            }
        });

        const formattedSubjects = subjects.map(sub => {
            const totalExams = sub.exams.length;
            const totalQuestions = sub.exams.reduce((sum, e) => sum + e.questions.length, 0);
            const completedCount = sub.exams.filter(e => e.attempts?.[0]?.status === "SUBMITTED").length;
            const progressPercentage = totalExams > 0 ? Math.round((completedCount / totalExams) * 100) : 0;

            return {
                id: sub.id,
                name: sub.name,
                code: sub.code,
                stream: sub.stream,
                description: sub.description,
                subcategories: sub.subcategories,
                icon: sub.icon,
                color: sub.color,
                totalExams,
                totalQuestions,
                completedExams: completedCount,
                progressPercentage,
            };
        });

        res.json({
            student: {
                name: profile?.name || req.user?.email?.split("@")[0] || "Student",
                gradeLevel,
                stream,
                isPremium: profile?.isPremium || false,
            },
            bannerExam,
            subjectsCount: formattedSubjects.length,
            subjects: formattedSubjects,
        });
    } catch (err) {
        console.error("Error in getDashboardExamSimulator:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/national-exams/subjects/:subjectId/exams ─────────────────────────
// List national exams for a subject (supports ordering, default: descending or ascending)
export const getExamsBySubject = async (req, res) => {
    const { subjectId } = req.params;
    const { order = "desc" } = req.query; // 'desc' (recent to oldest) or 'asc' (oldest to recent)
    const sortOrder = order.toLowerCase() === "asc" ? "asc" : "desc";

    try {
        const { gradeLevel, stream } = await getStudentContext(req);
        const studentId = req.user?.id;

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId }
        });

        if (!subject) {
            return res.status(404).json({ message: "Exam subject not found" });
        }

        const exams = await prisma.nationalExam.findMany({
            where: {
                subjectId,
                gradeLevel,
                OR: [
                    { stream: null },
                    { stream: "COMMON" },
                    { stream }
                ]
            },
            orderBy: { year: sortOrder },
            include: {
                questions: { select: { id: true } },
                attempts: studentId ? {
                    where: { studentId },
                    orderBy: { updatedAt: "desc" },
                    take: 1
                } : false
            }
        });

        const formattedExams = await Promise.all(exams.map(async exam => {
            const latestAttempt = exam.attempts?.[0] || null;
            const access = await getExamAccessState(studentId, exam);
            let userStatus = "NOT_STARTED";
            let actionLabel = "Start Exam";

            if (latestAttempt) {
                if (latestAttempt.status === "IN_PROGRESS" || latestAttempt.status === "PAUSED") {
                    userStatus = latestAttempt.status;
                    actionLabel = "Resume";
                } else if (latestAttempt.status === "SUBMITTED") {
                    userStatus = "SUBMITTED";
                    actionLabel = "Review Results";
                }
            }

            return {
                id: exam.id,
                subjectId: exam.subjectId,
                title: exam.title,
                year: exam.year,
                gradeLevel: exam.gradeLevel,
                stream: exam.stream,
                durationMinutes: exam.durationMinutes,
                passingScore: exam.passingScore,
                totalQuestions: exam.questions.length,
                isPremium: access.accessType !== "FREE",
                accessType: access.accessType,
                canAccess: access.fullAccess || access.accessType === "PREVIEW",
                canPurchase:
                    access.accessType !== "FREE" &&
                    (!access.fullAccess || !access.includesShortNotes),
                previewQuestionLimit: access.questionLimit,
                perExamPrice: access.perExamPrice,
                subjectExamsPrice: access.subjectExamsPrice,
                allSubjectsExamPrice: access.allSubjectsExamPrice,
                shortNotesPrice: access.shortNotesPrice,
                allShortNotesPrice: access.allShortNotesPrice,
                badge: "Official Paper",
                userStatus,
                actionLabel,
                latestAttempt: latestAttempt ? {
                    id: latestAttempt.id,
                    status: latestAttempt.status,
                    score: latestAttempt.score,
                    maxScore: latestAttempt.maxScore,
                    accuracyPercentage: latestAttempt.accuracyPercentage,
                    passed: latestAttempt.passed,
                    submittedAt: latestAttempt.submittedAt,
                } : null
            };
        }));

        const bundleOptions = await getExamBundleSummary(
            studentId,
            subjectId,
            gradeLevel,
            stream
        );

        res.json({
            subject: {
                id: subject.id,
                name: subject.name,
                code: subject.code,
                stream: subject.stream,
                description: subject.description,
            },
            sortOrder,
            totalExams: formattedExams.length,
            bundleOptions,
            exams: formattedExams
        });
    } catch (err) {
        console.error("Error in getExamsBySubject:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const getExamYears = async (req, res) => {
    try {
        const { gradeLevel, stream } = await getStudentContext(req);
        const studentId = req.user?.id;
        const summary = await getExamYearsSummary(studentId, gradeLevel, stream);
        res.json(summary);
    } catch (err) {
        console.error("Error in getExamYears:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const getExamsByYear = async (req, res) => {
    const parsedYear = Number(req.params.year);
    if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > 2100) {
        return res.status(400).json({ message: "A valid exam year is required" });
    }

    try {
        const { gradeLevel, stream } = await getStudentContext(req);
        const studentId = req.user?.id;

        const [exams, yearSummary, subjectsSummary] = await Promise.all([
            prisma.nationalExam.findMany({
                where: {
                    year: parsedYear,
                    gradeLevel,
                    OR: [{ stream: null }, { stream: "COMMON" }, { stream }],
                },
                orderBy: [{ subject: { order: "asc" } }, { order: "asc" }],
                include: {
                    subject: { select: { id: true, name: true, code: true, color: true } },
                    questions: { select: { id: true } },
                    attempts: studentId
                        ? {
                              where: { studentId },
                              orderBy: { updatedAt: "desc" },
                              take: 1,
                          }
                        : false,
                },
            }),
            getExamYearsSummary(studentId, gradeLevel, stream),
            getExamBundleSummary(studentId, null, gradeLevel, stream),
        ]);

        const formattedExams = await Promise.all(
            exams.map(async (exam) => {
                const latestAttempt = exam.attempts?.[0] || null;
                const access = await getExamAccessState(studentId, exam);
                let userStatus = "NOT_STARTED";
                let actionLabel = "Start Exam";
                if (latestAttempt) {
                    if (latestAttempt.status === "IN_PROGRESS" || latestAttempt.status === "PAUSED") {
                        userStatus = latestAttempt.status;
                        actionLabel = "Resume";
                    } else if (latestAttempt.status === "SUBMITTED") {
                        userStatus = "SUBMITTED";
                        actionLabel = "Review Results";
                    }
                }

                return {
                    id: exam.id,
                    subjectId: exam.subjectId,
                    subject: exam.subject,
                    title: exam.title,
                    year: exam.year,
                    gradeLevel: exam.gradeLevel,
                    stream: exam.stream,
                    durationMinutes: exam.durationMinutes,
                    passingScore: exam.passingScore,
                    totalQuestions: exam.questions.length,
                    isPremium: access.accessType !== "FREE",
                    accessType: access.accessType,
                    canAccess: access.fullAccess || access.accessType === "PREVIEW",
                    canPurchase:
                        access.accessType !== "FREE" &&
                        (!access.fullAccess || !access.includesShortNotes),
                    previewQuestionLimit: access.questionLimit,
                    perExamPrice: access.perExamPrice,
                    yearExamsPrice: access.yearExamsPrice,
                    allSubjectsExamPrice: access.allSubjectsExamPrice,
                    shortNotesPrice: access.shortNotesPrice,
                    userStatus,
                    actionLabel,
                };
            })
        );

        const yearBundle =
            yearSummary.years.find((y) => y.year === parsedYear) || {
                year: parsedYear,
                gradeLevel,
                totalExams: formattedExams.length,
                unpaidExamsCount: 0,
                hasAllExamsUnlocked: true,
                yearExamsPrice: 0,
                pendingPurchaseId: null,
            };

        res.json({
            year: parsedYear,
            gradeLevel,
            totalExams: formattedExams.length,
            yearBundle,
            allSubjectsBundle: subjectsSummary.allSubjectsBundle,
            exams: formattedExams,
        });
    } catch (err) {
        console.error("Error in getExamsByYear:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/national-exams/recommendations?topicId=... ───────────────────────
// From Short Notes -> Exams: recommend related exams & questions for a topic
export const getExamRecommendationsByTopic = async (req, res) => {
    try {
        const topicId = String(req.query.topicId || "").trim();
        if (!topicId) {
            return res.status(400).json({ message: "topicId is required" });
        }

        const studentId = req.user.id;
        const [profile, topic] = await Promise.all([
            prisma.studentProfile.findUnique({
                where: { userId: studentId },
                select: { gradeLevel: true, stream: true },
            }),
            prisma.examTopic.findUnique({
                where: { id: topicId },
                include: {
                    subject: { select: { id: true, name: true, code: true } },
                },
            }),
        ]);

        if (!topic) {
            return res.status(404).json({ message: "Topic not found" });
        }

        const questions = await prisma.examQuestion.findMany({
            where: {
                topicId,
                exam: {
                    subjectId: topic.subjectId,
                    ...(profile?.gradeLevel === 12
                        ? { gradeLevel: { in: [9, 10, 11, 12] } }
                        : profile?.gradeLevel
                          ? { gradeLevel: profile.gradeLevel }
                          : {}),
                },
            },
            orderBy: [{ exam: { year: "desc" } }, { order: "asc" }],
            include: {
                exam: {
                    select: {
                        id: true,
                        title: true,
                        year: true,
                        gradeLevel: true,
                        subjectId: true,
                        isPremium: true,
                        stream: true,
                    },
                },
                options: {
                    orderBy: { order: "asc" },
                    select: { id: true, text: true, imageUrl: true, order: true, isCorrect: true },
                },
            },
        });

        const examBuckets = new Map();
        const accessibleQuestions = [];
        const accessCache = new Map();

        for (const q of questions) {
            if (!accessCache.has(q.exam.id)) {
                accessCache.set(q.exam.id, await getExamAccessState(studentId, q.exam));
            }
            const access = accessCache.get(q.exam.id);
            const isQuestionAccessible =
                access.fullAccess ||
                (access.accessType === "PREVIEW" && q.order <= access.questionLimit);

            if (!examBuckets.has(q.exam.id)) {
                examBuckets.set(q.exam.id, {
                    examId: q.exam.id,
                    title: q.exam.title,
                    year: q.exam.year,
                    gradeLevel: q.exam.gradeLevel,
                    accessType: access.accessType,
                    canAccess: access.fullAccess || access.accessType === "PREVIEW",
                    fullAccess: access.fullAccess,
                    perExamPrice: access.perExamPrice,
                    matchingQuestionsCount: 0,
                });
            }
            examBuckets.get(q.exam.id).matchingQuestionsCount += 1;

            if (isQuestionAccessible && accessibleQuestions.length < 10) {
                accessibleQuestions.push({
                    id: q.id,
                    text: q.text,
                    resourceUrl: q.resourceUrl,
                    order: q.order,
                    examId: q.exam.id,
                    examTitle: q.exam.title,
                    examYear: q.exam.year,
                    options: q.options,
                });
            }
        }

        res.json({
            topic: {
                id: topic.id,
                name: topic.name,
                gradeLevel: topic.gradeLevel,
                subject: topic.subject,
            },
            totalMatchingQuestions: questions.length,
            accessibleQuestionsCount: accessibleQuestions.length,
            recommendedExams: Array.from(examBuckets.values()),
            sampleQuestions: accessibleQuestions,
        });
    } catch (err) {
        console.error("Get exam recommendations by topic error:", err);
        res.status(500).json({ message: "Failed to load exam recommendations for topic" });
    }
};

export const createExamPurchase = async (req, res) => {
    const { examId } = req.params;
    const studentId = req.user.id;
    const includesShortNotes = req.body?.includesShortNotes ?? false;
    const { paymentMethod, paymentReference, paymentNotes } = req.body || {};

    try {
        const { purchase } = await createStudentPurchaseRequest({
            studentId,
            scope: "EXAM",
            examId,
            includesExams: true,
            includesShortNotes,
            paymentMethod,
            paymentReference,
            paymentNotes,
        });

        res.status(201).json({
            message: "Purchase request created; access is granted after payment is confirmed",
            purchase,
            paymentRequired: true,
        });
    } catch (err) {
        if (err instanceof PurchaseError) {
            return res.status(err.status).json({ message: err.message, ...err.extra });
        }
        console.error("Create exam purchase error:", err);
        res.status(500).json({ message: "Failed to create exam purchase" });
    }
};

export const createBundleExamPurchase = async (req, res) => {
    const studentId = req.user.id;
    const {
        scope,
        allSubjects,
        year,
        examId,
        examIds,
        subjectId,
        subjectIds,
        gradeLevel,
        stream,
        includesExams = true,
        includesShortNotes = false,
        paymentMethod,
        paymentReference,
        paymentNotes,
    } = req.body || {};

    try {
        const inferredScope = scope
            ? scope
            : allSubjects
              ? "ALL_SUBJECTS"
              : year !== undefined && year !== null && year !== ""
                ? "YEAR"
                : Array.isArray(examIds) && examIds.length > 0
                  ? "MULTI_EXAM"
                  : Array.isArray(subjectIds) && subjectIds.length > 0 || subjectId
                    ? "SUBJECT"
                    : examId
                      ? "EXAM"
                      : null;

        if (!inferredScope) {
            return res.status(400).json({
                message: "Specify scope (MULTI_EXAM, SUBJECT, YEAR, ALL_SUBJECTS, or EXAM) and target items",
            });
        }

        const { purchase } = await createStudentPurchaseRequest({
            studentId,
            scope: inferredScope,
            examId,
            examIds,
            subjectId,
            subjectIds,
            year,
            gradeLevel,
            stream,
            includesExams,
            includesShortNotes,
            paymentMethod,
            paymentReference,
            paymentNotes,
        });

        res.status(201).json({
            message: "Bundle purchase request created; access is granted after payment is confirmed",
            purchase,
            paymentRequired: true,
        });
    } catch (err) {
        if (err instanceof PurchaseError) {
            return res.status(err.status).json({ message: err.message, ...err.extra });
        }
        console.error("Create bundle exam purchase error:", err);
        res.status(500).json({ message: "Failed to create bundle purchase" });
    }
};

export const getStudentExamPurchases = async (req, res) => {
    try {
        const purchases = await prisma.studentExamPurchase.findMany({
            where: { studentId: req.user.id },
            orderBy: { createdAt: "desc" },
            include: {
                exam: {
                    select: {
                        id: true,
                        title: true,
                        year: true,
                        gradeLevel: true,
                        subject: { select: { id: true, name: true } },
                    },
                },
                subject: {
                    select: { id: true, name: true, code: true },
                },
            },
        });
        res.json({ purchases });
    } catch (err) {
        console.error("Get student exam purchases error:", err);
        res.status(500).json({ message: "Failed to load exam purchases" });
    }
};

// ── POST /api/national-exams/:examId/start ────────────────────────────────────
// Starts or resumes an exam attempt. Returns questions without answers for student.
export const startExamAttempt = async (req, res) => {
    const { examId } = req.params;
    const studentId = req.user.id;

    try {
        const exam = await prisma.nationalExam.findUnique({
            where: { id: examId },
            include: {
                subject: { select: { id: true, name: true, color: true } },
                questions: {
                    orderBy: { order: "asc" },
                    include: {
                        options: {
                            orderBy: { order: "asc" },
                            select: { id: true, text: true, imageUrl: true, order: true }
                        }
                    }
                }
            }
        });

        if (!exam) {
            return res.status(404).json({ message: "National exam not found" });
        }

        const access = await getExamAccessState(studentId, exam);
        if (!access.fullAccess && access.accessType !== "PREVIEW") {
            return res.status(403).json({
                message: "Purchase this exam to continue.",
                isPurchaseRequired: true,
                accessType: access.accessType,
                perExamPrice: access.perExamPrice,
                shortNotesPrice: access.shortNotesPrice,
            });
        }

        // Check if there is an active attempt
        let attempt = await prisma.nationalExamAttempt.findFirst({
            where: { studentId, examId, status: { in: ["IN_PROGRESS", "PAUSED"] } },
            include: {
                exam: { select: { durationMinutes: true } },
                answers: {
                    select: {
                        questionId: true,
                        selectedOptionId: true,
                        textResponse: true,
                        isFlagged: true
                    }
                }
            }
        });

        if (!attempt) {
            attempt = await prisma.nationalExamAttempt.findFirst({
                where: { studentId, examId, status: "SUBMITTED" },
                orderBy: { submittedAt: "desc" },
                include: {
                    exam: { select: { durationMinutes: true } },
                    answers: {
                        select: {
                            questionId: true,
                            selectedOptionId: true,
                            textResponse: true,
                            isFlagged: true
                        }
                    }
                }
            });
        }

        if (attempt?.status === "SUBMITTED" && attempt.questionLimit && access.fullAccess) {
            attempt = null;
        } else if (
            attempt &&
            (attempt.status === "IN_PROGRESS" || attempt.status === "PAUSED") &&
            attempt.questionLimit &&
            access.fullAccess
        ) {
            attempt = await prisma.nationalExamAttempt.update({
                where: { id: attempt.id },
                data: {
                    questionLimit: null,
                    maxScore: exam.questions.length,
                },
                include: {
                    exam: { select: { durationMinutes: true } },
                    answers: {
                        select: {
                            questionId: true,
                            selectedOptionId: true,
                            textResponse: true,
                            isFlagged: true
                        }
                    }
                }
            });
        }

        if (!attempt) {
            attempt = await prisma.nationalExamAttempt.create({
                data: {
                    studentId,
                    examId,
                    status: "IN_PROGRESS",
                    maxScore: access.questionLimit
                        ? Math.min(exam.questions.length, access.questionLimit)
                        : exam.questions.length,
                    questionLimit: access.questionLimit,
                    timeRemainingSeconds: exam.durationMinutes * 60,
                    startedAt: new Date(),
                    lastResumedAt: new Date(),
                },
                include: { answers: true }
            });
        }

        const questionLimit = attempt.questionLimit ?? access.questionLimit;
        const questions = questionLimit
            ? exam.questions.slice(0, questionLimit)
            : exam.questions;

        res.json({
            attemptId: attempt.id,
            status: attempt.status,
            timeRemainingSeconds: Math.max(0, getAttemptTimeRemaining(attempt)),
            isPreview: Boolean(questionLimit),
            questionLimit,
            exam: {
                id: exam.id,
                title: exam.title,
                year: exam.year,
                gradeLevel: exam.gradeLevel,
                stream: exam.stream,
                durationMinutes: exam.durationMinutes,
                passingScore: exam.passingScore,
                subject: exam.subject,
                totalQuestions: questions.length,
            },
            questions,
            savedAnswers: attempt.answers || [],
        });
    } catch (err) {
        console.error("Error in startExamAttempt:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── POST /api/national-exams/:examId/retake ────────────────────────────────────
export const retakeExamAttempt = async (req, res) => {
    const { examId } = req.params;
    const studentId = req.user.id;

    try {
        const exam = await prisma.nationalExam.findUnique({
            where: { id: examId },
            include: {
                subject: { select: { id: true, name: true, color: true } },
                questions: {
                    orderBy: { order: "asc" },
                    include: {
                        options: {
                            orderBy: { order: "asc" },
                            select: { id: true, text: true, imageUrl: true, order: true }
                        }
                    }
                }
            }
        });

        if (!exam) {
            return res.status(404).json({ message: "National exam not found" });
        }

        const access = await getExamAccessState(studentId, exam);
        if (!access.fullAccess && access.accessType !== "PREVIEW") {
            return res.status(403).json({
                message: "Purchase this exam to continue.",
                isPurchaseRequired: true,
                accessType: access.accessType,
                perExamPrice: access.perExamPrice,
                shortNotesPrice: access.shortNotesPrice,
            });
        }

        const [activeAttempt, previousAttempt] = await Promise.all([
            prisma.nationalExamAttempt.findFirst({
                where: { studentId, examId, status: { in: ["IN_PROGRESS", "PAUSED"] } },
                select: { id: true }
            }),
            prisma.nationalExamAttempt.findFirst({
                where: { studentId, examId, status: "SUBMITTED" },
                select: { id: true }
            })
        ]);

        if (activeAttempt) {
            return res.status(409).json({
                message: "An exam attempt is already in progress.",
                attemptId: activeAttempt.id
            });
        }
        if (!previousAttempt) {
            return res.status(400).json({ message: "Submit an attempt before requesting a retake." });
        }

        const now = new Date();
        const attempt = await prisma.nationalExamAttempt.create({
            data: {
                studentId,
                examId,
                status: "IN_PROGRESS",
                maxScore: access.questionLimit
                    ? Math.min(exam.questions.length, access.questionLimit)
                    : exam.questions.length,
                questionLimit: access.questionLimit,
                timeRemainingSeconds: exam.durationMinutes * 60,
                startedAt: now,
                lastResumedAt: now
            }
        });

        res.status(201).json({
            attemptId: attempt.id,
            status: attempt.status,
            timeRemainingSeconds: attempt.timeRemainingSeconds,
            isPreview: Boolean(access.questionLimit),
            questionLimit: access.questionLimit,
            exam: {
                id: exam.id,
                title: exam.title,
                year: exam.year,
                gradeLevel: exam.gradeLevel,
                stream: exam.stream,
                durationMinutes: exam.durationMinutes,
                passingScore: exam.passingScore,
                subject: exam.subject,
                totalQuestions: access.questionLimit
                    ? Math.min(exam.questions.length, access.questionLimit)
                    : exam.questions.length,
            },
            questions: access.questionLimit
                ? exam.questions.slice(0, access.questionLimit)
                : exam.questions,
            savedAnswers: [],
        });
    } catch (err) {
        console.error("Error in retakeExamAttempt:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── POST /api/national-exams/attempts/:attemptId/pause ─────────────────────────
export const pauseExamAttempt = async (req, res) => {
    const { attemptId } = req.params;
    const studentId = req.user.id;

    try {
        const attempt = await prisma.nationalExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                exam: {
                    select: {
                        durationMinutes: true,
                        questions: {
                            orderBy: { order: "asc" },
                            select: { id: true },
                        },
                    },
                },
            }
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Attempt not found or unauthorized" });
        }
        if (attempt.status === "PAUSED") {
            return res.json({
                message: "Exam attempt is already paused",
                attemptId,
                status: attempt.status,
                timeRemainingSeconds: Math.max(0, attempt.timeRemainingSeconds ?? 0)
            });
        }
        if (attempt.status !== "IN_PROGRESS") {
            return res.status(400).json({ message: "Cannot pause an exam that is not in progress" });
        }

        const remainingSeconds = getAttemptTimeRemaining(attempt);
        if (remainingSeconds <= 0) {
            return res.status(400).json({ message: "Exam time limit has expired.", timeExpired: true });
        }

        const pausedAttempt = await prisma.nationalExamAttempt.update({
            where: { id: attemptId },
            data: {
                status: "PAUSED",
                timeRemainingSeconds: remainingSeconds,
                lastResumedAt: null
            }
        });

        res.json({
            message: "Exam attempt paused",
            attemptId,
            status: pausedAttempt.status,
            timeRemainingSeconds: pausedAttempt.timeRemainingSeconds
        });
    } catch (err) {
        console.error("Error in pauseExamAttempt:", err);
        res.status(500).json({ message: "Server error pausing exam attempt" });
    }
};

// ── POST /api/national-exams/attempts/:attemptId/resume ────────────────────────
export const resumeExamAttempt = async (req, res) => {
    const { attemptId } = req.params;
    const studentId = req.user.id;

    try {
        const attempt = await prisma.nationalExamAttempt.findUnique({
            where: { id: attemptId },
            include: { exam: { select: { durationMinutes: true } } }
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Attempt not found or unauthorized" });
        }
        if (attempt.status === "IN_PROGRESS") {
            return res.json({
                message: "Exam attempt is already in progress",
                attemptId,
                status: attempt.status,
                timeRemainingSeconds: Math.max(0, getAttemptTimeRemaining(attempt))
            });
        }
        if (attempt.status !== "PAUSED") {
            return res.status(400).json({ message: "Cannot resume an exam that is not paused" });
        }
        if ((attempt.timeRemainingSeconds ?? 0) <= 0) {
            return res.status(400).json({ message: "Exam time limit has expired.", timeExpired: true });
        }

        const resumedAt = new Date();
        const resumedAttempt = await prisma.nationalExamAttempt.update({
            where: { id: attemptId },
            data: {
                status: "IN_PROGRESS",
                lastResumedAt: resumedAt
            }
        });

        res.json({
            message: "Exam attempt resumed",
            attemptId,
            status: resumedAttempt.status,
            timeRemainingSeconds: resumedAttempt.timeRemainingSeconds
        });
    } catch (err) {
        console.error("Error in resumeExamAttempt:", err);
        res.status(500).json({ message: "Server error resuming exam attempt" });
    }
};

// ── PUT /api/national-exams/attempts/:attemptId/save-progress ─────────────────
// Autosaves student answers and time remaining while exam is in progress
export const saveExamProgress = async (req, res) => {
    const { attemptId } = req.params;
    const { answers, timeRemainingSeconds } = req.body;
    const studentId = req.user.id;

    try {
        const attempt = await prisma.nationalExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                exam: {
                    select: {
                        durationMinutes: true,
                        questions: {
                            orderBy: { order: "asc" },
                            select: {
                                id: true,
                                options: { select: { id: true } }
                            }
                        }
                    }
                }
            }
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Attempt not found or unauthorized" });
        }

        if (attempt.status !== "IN_PROGRESS") {
            return res.status(400).json({ message: "Cannot save progress for an exam that is not in progress" });
        }

        const serverRemainingSeconds = getAttemptTimeRemaining(attempt);
        if (serverRemainingSeconds < -600) {
            return res.status(400).json({
                message: "Exam time limit has expired.",
                timeExpired: true
            });
        }

        let requestedRemainingSeconds = serverRemainingSeconds;
        if (timeRemainingSeconds !== undefined) {
            const parsedRemainingSeconds = Number(timeRemainingSeconds);
            if (!Number.isFinite(parsedRemainingSeconds) || parsedRemainingSeconds < 0) {
                return res.status(400).json({ message: "timeRemainingSeconds must be a non-negative number" });
            }
            requestedRemainingSeconds = Math.floor(parsedRemainingSeconds);
        }
        const savedRemainingSeconds = Math.min(requestedRemainingSeconds, serverRemainingSeconds);

        // Bulk upsert answers efficiently instead of sequential query loop
        if (Array.isArray(answers) && answers.length > 0) {
            const dedupedByQuestion = new Map();
            for (const ans of answers) {
                if (ans && ans.questionId) {
                    dedupedByQuestion.set(ans.questionId, ans);
                }
            }
            const validAnswers = Array.from(dedupedByQuestion.values());
            const examQuestions = attempt.exam?.questions || [];
            const permittedQuestions = attempt.questionLimit
                ? examQuestions.slice(0, attempt.questionLimit)
                : examQuestions;
            const optionsByQuestionId = new Map(
                permittedQuestions.map((question) => [
                    question.id,
                    new Set((question.options || []).map((opt) => opt.id)),
                ])
            );
            if (validAnswers.some((answer) => !optionsByQuestionId.has(answer.questionId))) {
                return res.status(400).json({
                    message: "Answers include questions outside this exam attempt",
                });
            }
            if (
                validAnswers.some(
                    (answer) =>
                        answer.selectedOptionId &&
                        !optionsByQuestionId.get(answer.questionId)?.has(answer.selectedOptionId)
                )
            ) {
                return res.status(400).json({
                    message: "Answers include an invalid selectedOptionId for the question",
                });
            }
            if (validAnswers.length > 0) {
                const questionIds = validAnswers.map(a => a.questionId);
                await prisma.$transaction([
                    prisma.nationalExamAnswer.deleteMany({
                        where: {
                            attemptId,
                            questionId: { in: questionIds }
                        }
                    }),
                    prisma.nationalExamAnswer.createMany({
                        data: validAnswers.map(ans => ({
                            attemptId,
                            questionId: ans.questionId,
                            selectedOptionId: ans.selectedOptionId || null,
                            textResponse: ans.textResponse || null,
                            isFlagged: Boolean(ans.isFlagged),
                            isCorrect: false
                        }))
                    })
                ]);
            }
        }

        await prisma.nationalExamAttempt.update({
            where: { id: attemptId },
            data: {
                timeRemainingSeconds: savedRemainingSeconds,
                lastResumedAt: new Date()
            }
        });

        res.json({
            message: "Progress saved successfully",
            timeRemainingSeconds: Math.max(0, savedRemainingSeconds)
        });
    } catch (err) {
        console.error("Error in saveExamProgress:", err);
        res.status(500).json({ message: "Server error saving exam progress" });
    }
};

// ── POST /api/national-exams/attempts/:attemptId/submit ────────────────────────
// Submits exam attempt, grades answers, computes accuracy & score
export const submitExamAttempt = async (req, res) => {
    const { attemptId } = req.params;
    const { answers } = req.body;
    const studentId = req.user.id;

    try {
        const attempt = await prisma.nationalExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                exam: {
                    include: {
                        questions: {
                            orderBy: { order: "asc" },
                            include: { options: true }
                        }
                    }
                }
            }
        });

        if (!attempt || attempt.studentId !== studentId) {
            return res.status(404).json({ message: "Attempt not found or unauthorized" });
        }

        if (attempt.status !== "IN_PROGRESS") {
            return res.status(400).json({
                message: attempt.status === "SUBMITTED"
                    ? "Exam has already been submitted"
                    : "Exam attempt is not in progress",
                attemptId
            });
        }

        const questions = attempt.questionLimit
            ? attempt.exam.questions.slice(0, attempt.questionLimit)
            : attempt.exam.questions;
        if (!questions || questions.length === 0) {
            return res.status(400).json({ message: "Cannot submit an exam with no questions" });
        }

        // Preserve the existing 10-minute network grace period.
        const durationMinutes = attempt.exam.durationMinutes || 60;
        const remainingSeconds = getAttemptTimeRemaining(attempt);
        if (remainingSeconds < -600) {
            await prisma.nationalExamAttempt.update({
                where: { id: attemptId },
                data: {
                    status: "SUBMITTED",
                    timeRemainingSeconds: 0,
                    lastResumedAt: null,
                    submittedAt: new Date()
                }
            });
            return res.status(400).json({
                message: "Exam submission rejected: Exam time limit has expired.",
                timeExpired: true,
                allowedDurationMinutes: durationMinutes,
                elapsedMinutes: Math.round((durationMinutes * 60 - remainingSeconds) / 60)
            });
        }

        const maxScore = questions.length;
        let score = 0;

        // Merge submitted answers with any previously saved answers in db
        const submittedAnswersMap = new Map();
        if (Array.isArray(answers)) {
            answers.forEach(a => {
                if (a && a.questionId) submittedAnswersMap.set(a.questionId, a);
            });
        }

        const existingAnswers = await prisma.nationalExamAnswer.findMany({
            where: { attemptId }
        });
        existingAnswers.forEach(a => {
            if (!submittedAnswersMap.has(a.questionId)) {
                submittedAnswersMap.set(a.questionId, a);
            }
        });

        // Grade each question
        const processedAnswers = [];
        for (const q of questions) {
            const userAns = submittedAnswersMap.get(q.id);
            const optionIdSet = new Set(q.options.map(o => o.id));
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
            const correctOption = q.options.find(o => o.isCorrect);
            let isCorrect = false;

            if (safeSelectedOptionId) {
                isCorrect = correctOption ? safeSelectedOptionId === correctOption.id : false;
            } else if (rawText && correctOption) {
                isCorrect = rawText.trim().toLowerCase() === correctOption.text.trim().toLowerCase();
            }

            if (isCorrect) score++;

            processedAnswers.push({
                attemptId,
                questionId: q.id,
                selectedOptionId: safeSelectedOptionId,
                textResponse: rawText,
                isFlagged: Boolean(userAns?.isFlagged),
                isCorrect
            });
        }

        const accuracyPercentage = maxScore > 0 ? parseFloat(((score / maxScore) * 100).toFixed(1)) : 0;
        const passed = accuracyPercentage >= attempt.exam.passingScore;
        const incorrectAnswers = maxScore - score;

        // Transaction to save answers and update attempt using high-performance bulk operations
        await prisma.$transaction(async (tx) => {
            // Delete previous answers in one query
            await tx.nationalExamAnswer.deleteMany({
                where: { attemptId }
            });

            // Bulk insert all graded answers in a single batch
            await tx.nationalExamAnswer.createMany({
                data: processedAnswers
            });

            // Update attempt record
            await tx.nationalExamAttempt.update({
                where: { id: attemptId },
                data: {
                    status: "SUBMITTED",
                    score,
                    maxScore,
                    correctAnswers: score,
                    incorrectAnswers,
                    accuracyPercentage,
                    passed,
                    timeRemainingSeconds: 0,
                    lastResumedAt: null,
                    submittedAt: new Date()
                }
            });
        });

        res.json({
            message: "Exam submitted successfully",
            attemptId,
            examId: attempt.examId,
            examTitle: attempt.exam.title,
            score,
            maxScore,
            accuracyPercentage,
            correctAnswers: score,
            incorrectAnswers,
            passingScore: attempt.exam.passingScore,
            passed,
            previewComplete: Boolean(attempt.questionLimit),
            purchaseRequired: Boolean(attempt.questionLimit),
        });
    } catch (err) {
        console.error("Error in submitExamAttempt:", err);
        res.status(500).json({ message: "Server error submitting exam attempt" });
    }
};

// ── GET /api/national-exams/attempts/:attemptId ───────────────────────────────
// Results Page (Screen 6): Returns score breakdown and question review
export const getExamAttemptResult = async (req, res) => {
    const { attemptId } = req.params;
    const studentId = req.user.id;

    try {
        const attempt = await prisma.nationalExamAttempt.findUnique({
            where: { id: attemptId },
            include: {
                exam: {
                    include: {
                        subject: { select: { id: true, name: true, color: true } },
                        questions: {
                            orderBy: { order: "asc" },
                            include: {
                                options: { orderBy: { order: "asc" } }
                            }
                        }
                    }
                },
                answers: true
            }
        });

        if (!attempt) {
            return res.status(404).json({ message: "Attempt not found" });
        }

        if (attempt.studentId !== studentId && req.user.role !== "CONTENT_MANAGER") {
            return res.status(403).json({ message: "Access denied" });
        }

        if (req.user.role === "STUDENT" && attempt.status !== "SUBMITTED") {
            return res.status(403).json({
                message: "Exam results are only available after submitting the attempt.",
            });
        }

        const answerMap = new Map(attempt.answers.map(a => [a.questionId, a]));

        const attemptedQuestions = attempt.questionLimit
            ? attempt.exam.questions.slice(0, attempt.questionLimit)
            : attempt.exam.questions;
        const questionsReview = attemptedQuestions.map(q => {
            const userAns = answerMap.get(q.id);
            const correctOpt = q.options.find(o => o.isCorrect);
            const chosenOpt = q.options.find(o => o.id === userAns?.selectedOptionId);

            return {
                id: q.id,
                order: q.order,
                text: q.text,
                resourceUrl: q.resourceUrl,
                explanation: q.explanation,
                explanationImageUrl: q.explanationImageUrl,
                options: q.options.map(opt => ({
                    id: opt.id,
                    text: opt.text,
                    imageUrl: opt.imageUrl,
                    order: opt.order,
                    isCorrect: opt.isCorrect,
                    isSelected: opt.id === userAns?.selectedOptionId
                })),
                userAnswer: {
                    selectedOptionId: userAns?.selectedOptionId || null,
                    selectedOptionText: chosenOpt?.text || null,
                    textResponse: userAns?.textResponse || null,
                    isFlagged: userAns?.isFlagged || false,
                },
                correctAnswer: {
                    optionId: correctOpt?.id || null,
                    text: correctOpt?.text || null
                },
                wasCorrect: userAns?.isCorrect || false,
                isCorrect: Boolean(userAns?.isCorrect),
                correctOptionId: correctOpt?.id || null
            };
        });

        res.json({
            attemptId: attempt.id,
            status: attempt.status,
            score: attempt.score,
            maxScore: attempt.maxScore,
            correctAnswers: attempt.correctAnswers,
            incorrectAnswers: attempt.incorrectAnswers,
            accuracyPercentage: attempt.accuracyPercentage,
            passed: attempt.passed,
            isPreview: Boolean(attempt.questionLimit),
            startedAt: attempt.startedAt,
            submittedAt: attempt.submittedAt,
            exam: {
                id: attempt.exam.id,
                title: attempt.exam.title,
                year: attempt.exam.year,
                gradeLevel: attempt.exam.gradeLevel,
                stream: attempt.exam.stream,
                passingScore: attempt.exam.passingScore,
                subject: attempt.exam.subject
            },
            questions: questionsReview
        });
    } catch (err) {
        console.error("Error in getExamAttemptResult:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── Content Manager CRUD ──────────────────────────────────────────────────────
export const getAdminSubjects = async (req, res) => {
    const { gradeLevel } = req.query;
    try {
        const whereClause = {};
        if (gradeLevel) {
            whereClause.gradeLevels = { has: parseInt(gradeLevel, 10) };
        }
        const subjects = await prisma.examSubject.findMany({
            where: whereClause,
            orderBy: [{ order: "asc" }, { name: "asc" }],
            include: {
                exams: {
                    select: {
                        id: true,
                        title: true,
                        year: true,
                        gradeLevel: true,
                        stream: true,
                        durationMinutes: true,
                        isPremium: true,
                        _count: { select: { questions: true } }
                    }
                }
            }
        });
        res.json(subjects);
    } catch (err) {
        console.error("Error in getAdminSubjects:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const createExamSubject = async (req, res) => {
    const { name, code, gradeLevels, stream, description, subcategories, icon, color, order } = req.body;
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!trimmedName) {
        return res.status(400).json({ message: "Subject name is required" });
    }

    const parsedGradeLevels = Array.isArray(gradeLevels)
        ? gradeLevels.map(g => parseInt(g, 10))
        : [];
    if (parsedGradeLevels.length === 0 || parsedGradeLevels.some(g => !Number.isInteger(g))) {
        return res.status(400).json({ message: "At least one valid grade level is required" });
    }

    const normalizedStream = stream ? String(stream).trim().toUpperCase() : null;

    try {
        const existingCandidates = await prisma.examSubject.findMany({
            where: {
                gradeLevels: { hasSome: parsedGradeLevels },
                name: { equals: trimmedName, mode: "insensitive" },
            },
            select: { id: true, name: true, stream: true },
        });
        const duplicate = existingCandidates.find((c) => (
            !parsedGradeLevels.includes(12)
            || c.stream === "COMMON"
            || normalizedStream === "COMMON"
            || (c.stream || null) === normalizedStream
        ));
        if (duplicate) {
            return res.status(409).json({
                message: `Subject "${duplicate.name}" already exists for this grade${normalizedStream ? ` (${normalizedStream})` : ""}.`,
            });
        }

        const subject = await prisma.examSubject.create({
            data: {
                name: trimmedName,
                code: code || null,
                gradeLevels: parsedGradeLevels,
                stream: normalizedStream,
                description: description || null,
                subcategories: subcategories || null,
                icon: icon || null,
                color: color || "#0F4C81",
                order: order !== undefined ? parseInt(order, 10) : 0
            }
        });
        res.status(201).json(subject);
    } catch (err) {
        console.error("Error in createExamSubject:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateExamSubject = async (req, res) => {
    const { id } = req.params;
    const { name, code, gradeLevels, stream, description, subcategories, icon, color, order } = req.body;
    const trimmedName = typeof name === "string" ? name.trim() : undefined;
    if (name !== undefined && !trimmedName) {
        return res.status(400).json({ message: "Subject name cannot be empty" });
    }

    try {
        const existing = await prisma.examSubject.findUnique({ where: { id } });
        if (!existing) {
            return res.status(404).json({ message: "Subject not found" });
        }

        const nextGradeLevels = Array.isArray(gradeLevels)
            ? gradeLevels.map(g => parseInt(g, 10))
            : existing.gradeLevels;
        const nextStream = stream !== undefined
            ? (stream ? String(stream).trim().toUpperCase() : null)
            : existing.stream;
        const nextName = trimmedName ?? existing.name;

        const conflicts = await prisma.examSubject.findMany({
            where: {
                id: { not: id },
                gradeLevels: { hasSome: nextGradeLevels },
                name: { equals: nextName, mode: "insensitive" },
            },
            select: { id: true, name: true, stream: true },
        });
        const duplicate = conflicts.find((c) => (
            !nextGradeLevels.includes(12)
            || c.stream === "COMMON"
            || nextStream === "COMMON"
            || (c.stream || null) === (nextStream || null)
        ));
        if (duplicate) {
            return res.status(409).json({
                message: `Subject "${duplicate.name}" already exists for this grade${nextStream ? ` (${nextStream})` : ""}.`,
            });
        }

        const subject = await prisma.examSubject.update({
            where: { id },
            data: {
                ...(trimmedName !== undefined && { name: trimmedName }),
                ...(code !== undefined && { code }),
                ...(Array.isArray(gradeLevels) && { gradeLevels: nextGradeLevels }),
                ...(stream !== undefined && { stream: nextStream }),
                ...(description !== undefined && { description }),
                ...(subcategories !== undefined && { subcategories }),
                ...(icon !== undefined && { icon }),
                ...(color !== undefined && { color }),
                ...(order !== undefined && { order: parseInt(order, 10) })
            }
        });
        res.json(subject);
    } catch (err) {
        console.error("Error in updateExamSubject:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const deleteExamSubject = async (req, res) => {
    const { id } = req.params;
    try {
        const subject = await prisma.examSubject.findUnique({
            where: { id },
            include: {
                exams: {
                    include: {
                        questions: {
                            include: { options: { select: { imageUrl: true } } },
                        },
                    },
                },
                chapters: {
                    include: {
                        notes: { select: { pdfUrl: true, content: true } },
                    },
                },
            },
        });
        if (!subject) {
            return res.status(404).json({ message: "Subject not found" });
        }

        const filesToDelete = [];
        for (const exam of subject.exams) {
            for (const q of exam.questions) {
                if (q.resourceUrl) filesToDelete.push(q.resourceUrl);
                if (q.explanationImageUrl) filesToDelete.push(q.explanationImageUrl);
                for (const opt of q.options) {
                    if (opt.imageUrl) filesToDelete.push(opt.imageUrl);
                }
            }
        }
        for (const ch of subject.chapters) {
            if (ch.pdfUrl) filesToDelete.push(ch.pdfUrl);
            filesToDelete.push(...extractUploadUrlsFromText(ch.content));
            for (const n of ch.notes) {
                if (n.pdfUrl) filesToDelete.push(n.pdfUrl);
                filesToDelete.push(...extractUploadUrlsFromText(n.content));
            }
        }

        await prisma.examSubject.delete({ where: { id } });
        await deleteLocalFiles(filesToDelete);

        res.json({ message: "Subject deleted successfully" });
    } catch (err) {
        console.error("Error in deleteExamSubject:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const getAdminExams = async (req, res) => {
    const { gradeLevel, subjectId, stream } = req.query;
    try {
        const whereClause = {};
        if (gradeLevel) whereClause.gradeLevel = parseInt(gradeLevel, 10);
        if (subjectId) whereClause.subjectId = subjectId;
        if (stream && stream !== "ALL") whereClause.stream = stream;

        const exams = await prisma.nationalExam.findMany({
            where: whereClause,
            orderBy: [{ gradeLevel: "asc" }, { year: "desc" }, { order: "asc" }],
            include: {
                subject: { select: { id: true, name: true, color: true, icon: true, code: true } },
                _count: { select: { questions: true, attempts: true } }
            }
        });
        res.json(exams);
    } catch (err) {
        console.error("Error in getAdminExams:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const getAdminExamDetail = async (req, res) => {
    const { id } = req.params;
    try {
        const exam = await prisma.nationalExam.findUnique({
            where: { id },
            include: {
                subject: true,
                questions: {
                    orderBy: { order: "asc" },
                    include: {
                        options: { orderBy: { order: "asc" } }
                    }
                }
            }
        });
        if (!exam) return res.status(404).json({ message: "National exam not found" });
        res.json(exam);
    } catch (err) {
        console.error("Error in getAdminExamDetail:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const createNationalExam = async (req, res) => {
    const { subjectId, title, year, gradeLevel, stream, durationMinutes, passingScore, order } = req.body;
    try {
        const exam = await prisma.nationalExam.create({
            data: {
                subjectId,
                title,
                year: parseInt(year, 10),
                gradeLevel: parseInt(gradeLevel, 10),
                stream: stream || null,
                durationMinutes: durationMinutes ? parseInt(durationMinutes, 10) : 120,
                passingScore:
                    passingScore !== undefined && passingScore !== null && passingScore !== ""
                        ? parseInt(passingScore, 10)
                        : 50,
                isPremium: false,
                order: order !== undefined && order !== null && order !== "" ? parseInt(order, 10) : 0
            },
            include: {
                subject: true,
                _count: { select: { questions: true } }
            }
        });
        res.status(201).json(exam);
    } catch (err) {
        console.error("Error in createNationalExam:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateNationalExam = async (req, res) => {
    const { id } = req.params;
    const { title, year, gradeLevel, stream, durationMinutes, passingScore, order } = req.body;
    try {
        const exam = await prisma.nationalExam.update({
            where: { id },
            data: {
                ...(title && { title }),
                ...(year && { year: parseInt(year, 10) }),
                ...(gradeLevel && { gradeLevel: parseInt(gradeLevel, 10) }),
                ...(stream !== undefined && { stream: stream || null }),
                ...(durationMinutes && { durationMinutes: parseInt(durationMinutes, 10) }),
                ...(passingScore && { passingScore: parseInt(passingScore, 10) }),
                ...(order !== undefined && { order: parseInt(order, 10) })
            },
            include: {
                subject: true,
                _count: { select: { questions: true } }
            }
        });
        res.json(exam);
    } catch (err) {
        console.error("Error in updateNationalExam:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const deleteNationalExam = async (req, res) => {
    const { id } = req.params;
    try {
        const exam = await prisma.nationalExam.findUnique({
            where: { id },
            include: {
                questions: {
                    include: { options: { select: { imageUrl: true } } },
                },
            },
        });
        if (!exam) {
            return res.status(404).json({ message: "National exam not found" });
        }

        const filesToDelete = [];
        for (const q of exam.questions) {
            if (q.resourceUrl) filesToDelete.push(q.resourceUrl);
            if (q.explanationImageUrl) filesToDelete.push(q.explanationImageUrl);
            for (const opt of q.options) {
                if (opt.imageUrl) filesToDelete.push(opt.imageUrl);
            }
        }

        await prisma.nationalExam.delete({ where: { id } });
        await deleteLocalFiles(filesToDelete);

        res.json({ message: "Exam deleted successfully" });
    } catch (err) {
        console.error("Error in deleteNationalExam:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const getExamQuestions = async (req, res) => {
    const { examId } = req.params;
    try {
        const questions = await prisma.examQuestion.findMany({
            where: { examId },
            orderBy: { order: "asc" },
            include: {
                options: { orderBy: { order: "asc" } }
            }
        });
        res.json(questions);
    } catch (err) {
        console.error("Error in getExamQuestions:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── Process Question Files (Local Disk Storage) ───────────────────────────────
const processQuestionFiles = async (req) => {
    let finalResourceUrl = req.body.resourceUrl !== undefined ? req.body.resourceUrl : undefined;
    let finalExplanationImageUrl = req.body.explanationImageUrl !== undefined ? req.body.explanationImageUrl : undefined;

    let hasOptions = false;
    let options = req.body.options;
    if (typeof options === "string") {
        try {
            options = JSON.parse(options);
            hasOptions = true;
        } catch (e) {
            console.warn("Failed to parse options JSON string:", e.message);
        }
    } else if (Array.isArray(options)) {
        hasOptions = true;
    }

    const files = req.files || (req.file ? [req.file] : []);
    for (const file of files) {
        const field = (file.fieldname || "").trim();

        if (/^(questionImage|question_image|resourceUrl|image|questionFile|question)$/i.test(field)) {
            const saved = await saveBufferToLocalDisk(file.buffer, {
                prefix: "question",
                filename: file.originalname || "question.png",
                mimetype: file.mimetype,
            });
            finalResourceUrl = saved.url;
        } else if (/^(explanationImage|explanation_image|explanationImageUrl|explanationFile|explanation)$/i.test(field)) {
            const saved = await saveBufferToLocalDisk(file.buffer, {
                prefix: "explanation",
                filename: file.originalname || "explanation.png",
                mimetype: file.mimetype,
            });
            finalExplanationImageUrl = saved.url;
        } else {
            const match = field.match(/option(?:Image|_image|s)?(?:\[|_)?(\d+)(?:\]|_image|Image)?/i);
            if (match && match[1] !== undefined) {
                const optIndex = parseInt(match[1], 10);
                const saved = await saveBufferToLocalDisk(file.buffer, {
                    prefix: `option_${optIndex}`,
                    filename: file.originalname || `option_${optIndex}.png`,
                    mimetype: file.mimetype,
                });

                if (!Array.isArray(options)) {
                    options = [];
                }
                hasOptions = true;

                if (!options[optIndex]) {
                    options[optIndex] = { text: "", isCorrect: false };
                }
                options[optIndex].imageUrl = saved.url;
            }
        }
    }

    return {
        resourceUrl: finalResourceUrl,
        explanationImageUrl: finalExplanationImageUrl,
        options: hasOptions ? options.filter(Boolean) : undefined
    };
};

export const uploadExamImage = async (req, res) => {
    try {
        const file = req.file || (req.files && req.files[0]);
        if (!file) {
            return res.status(400).json({ message: "No image file provided" });
        }
        const saved = await saveBufferToLocalDisk(file.buffer, {
            prefix: "exam",
            filename: file.originalname || "image.png",
            mimetype: file.mimetype,
        });
        res.status(201).json({ url: saved.url, filename: saved.filename });
    } catch (err) {
        console.error("Error in uploadExamImage:", err);
        res.status(500).json({ message: "Upload failed", detail: err.message });
    }
};

export const addExamQuestion = async (req, res) => {
    const { examId } = req.params;
    let { text, type, resourceUrl, explanationImageUrl, explanation, order } = req.body;

    try {
        const fileData = await processQuestionFiles(req);
        if (fileData.resourceUrl !== undefined) resourceUrl = fileData.resourceUrl;
        if (fileData.explanationImageUrl !== undefined) explanationImageUrl = fileData.explanationImageUrl;
        const options = fileData.options || [];

        let questionOrder = order ? parseInt(order, 10) : undefined;
        if (questionOrder === undefined || isNaN(questionOrder)) {
            const maxAgg = await prisma.examQuestion.aggregate({
                where: { examId },
                _max: { order: true },
            });
            questionOrder = (maxAgg._max.order ?? 0) + 1;
        }

        const question = await prisma.examQuestion.create({
            data: {
                examId,
                text: text || (resourceUrl ? "See attached question" : ""),
                type: type || "SINGLE_CHOICE",
                resourceUrl: resourceUrl || null,
                explanationImageUrl: explanationImageUrl || null,
                explanation: explanation || null,
                order: questionOrder,
                options: {
                    create: options.map((opt, idx) => ({
                        text: opt.text || "",
                        isCorrect: Boolean(opt.isCorrect === true || opt.isCorrect === "true"),
                        imageUrl: opt.imageUrl || null,
                        order: opt.order ? parseInt(opt.order, 10) : idx + 1
                    }))
                }
            },
            include: { options: { orderBy: { order: "asc" } } }
        });
        res.status(201).json(question);
    } catch (err) {
        console.error("Error in addExamQuestion:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateExamQuestion = async (req, res) => {
    const { questionId } = req.params;
    let { text, type, resourceUrl, explanationImageUrl, explanation } = req.body;

    try {
        const existing = await prisma.examQuestion.findUnique({
            where: { id: questionId },
            include: { options: { select: { imageUrl: true } } },
        });
        if (!existing) {
            return res.status(404).json({ message: "Question not found" });
        }

        const fileData = await processQuestionFiles(req);
        if (fileData.resourceUrl !== undefined) resourceUrl = fileData.resourceUrl;
        if (fileData.explanationImageUrl !== undefined) explanationImageUrl = fileData.explanationImageUrl;
        const options = fileData.options;

        const updated = await prisma.$transaction(async (tx) => {
            await tx.examQuestion.update({
                where: { id: questionId },
                data: {
                    ...(text !== undefined && { text }),
                    ...(type && { type }),
                    ...(resourceUrl !== undefined && { resourceUrl: resourceUrl || null }),
                    ...(explanation !== undefined && { explanation: explanation || null }),
                    ...(explanationImageUrl !== undefined && { explanationImageUrl: explanationImageUrl || null }),
                }
            });

            if (Array.isArray(options) && options.length > 0) {
                await tx.examQuestionOption.deleteMany({ where: { questionId } });
                await tx.examQuestionOption.createMany({
                    data: options.map((opt, idx) => ({
                        questionId,
                        text: opt.text || "",
                        isCorrect: Boolean(opt.isCorrect === true || opt.isCorrect === "true"),
                        imageUrl: opt.imageUrl || null,
                        order: opt.order ? parseInt(opt.order, 10) : idx + 1
                    }))
                });
            }

            return tx.examQuestion.findUnique({
                where: { id: questionId },
                include: { options: { orderBy: { order: "asc" } } }
            });
        });

        const filesToDelete = [];
        if (existing.resourceUrl && updated.resourceUrl !== existing.resourceUrl) {
            filesToDelete.push(existing.resourceUrl);
        }
        if (existing.explanationImageUrl && updated.explanationImageUrl !== existing.explanationImageUrl) {
            filesToDelete.push(existing.explanationImageUrl);
        }
        if (Array.isArray(options) && options.length > 0) {
            const retainedOptionImages = new Set(updated.options.map((o) => o.imageUrl).filter(Boolean));
            for (const oldOpt of existing.options) {
                if (oldOpt.imageUrl && !retainedOptionImages.has(oldOpt.imageUrl)) {
                    filesToDelete.push(oldOpt.imageUrl);
                }
            }
        }
        await deleteLocalFiles(filesToDelete);

        res.json(updated);
    } catch (err) {
        console.error("Error in updateExamQuestion:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const deleteExamQuestion = async (req, res) => {
    const { questionId } = req.params;
    try {
        const existing = await prisma.examQuestion.findUnique({
            where: { id: questionId },
            include: { options: { select: { imageUrl: true } } },
        });
        if (!existing) {
            return res.status(404).json({ message: "Question not found" });
        }

        const filesToDelete = [
            existing.resourceUrl,
            existing.explanationImageUrl,
            ...existing.options.map((o) => o.imageUrl),
        ];

        await prisma.examQuestion.delete({ where: { id: questionId } });
        await deleteLocalFiles(filesToDelete);

        res.json({ message: "Question deleted successfully" });
    } catch (err) {
        console.error("Error in deleteExamQuestion:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const reorderExamQuestions = async (req, res) => {
    const { examId } = req.params;
    const { questionIds } = req.body;
    if (!Array.isArray(questionIds) || questionIds.length === 0) {
        return res.status(400).json({ message: "questionIds array is required" });
    }

    try {
        const existing = await prisma.examQuestion.findMany({
            where: { examId },
            select: { id: true },
        });
        const existingSet = new Set(existing.map((q) => q.id));
        const uniqueIds = new Set(questionIds);
        if (
            uniqueIds.size !== questionIds.length ||
            questionIds.length !== existing.length ||
            questionIds.some((id) => !existingSet.has(id))
        ) {
            return res.status(400).json({ message: "Provide every exam question ID exactly once" });
        }

        await prisma.$transaction([
            ...questionIds.map((id, index) =>
                prisma.examQuestion.update({
                    where: { id },
                    data: { order: -(index + 1) },
                })
            ),
            ...questionIds.map((id, index) =>
                prisma.examQuestion.update({
                    where: { id },
                    data: { order: index + 1 },
                })
            ),
        ]);

        const updated = await prisma.examQuestion.findMany({
            where: { examId },
            orderBy: { order: "asc" },
            include: { options: { orderBy: { order: "asc" } } },
        });
        res.json(updated);
    } catch (err) {
        console.error("Error in reorderExamQuestions:", err);
        res.status(500).json({ message: "Server error reordering questions" });
    }
};
