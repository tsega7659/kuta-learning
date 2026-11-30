import { prisma } from "../../prisma.js";

const hasExamAccess = (exam, isGlobalPremium, accesses) => {
    if (!exam.isPremium) return true;
    if (isGlobalPremium) return true;
    const now = new Date();
    return accesses.some(
        (a) =>
            a.gradeLevel === exam.gradeLevel &&
            a.subjectId === exam.subjectId &&
            exam.year >= a.startYear &&
            exam.year <= a.endYear &&
            (!a.expiresAt || new Date(a.expiresAt) > now)
    );
};

// ── GET /api/student/subjects/:subjectId/topics ───────────────────────────────
export const getStudentSubjectTopics = async (req, res) => {
    try {
        const { subjectId } = req.params;
        const year = req.query.year ? Number(req.query.year) : null;
        const gradeLevel = req.query.gradeLevel ? Number(req.query.gradeLevel) : null;

        const topics = await prisma.examTopic.findMany({
            where: {
                subjectId,
                ...(gradeLevel ? { gradeLevel } : {}),
                questions: {
                    some: {
                        exam: {
                            subjectId,
                            ...(year ? { year } : {}),
                            ...(gradeLevel ? { gradeLevel } : {}),
                        },
                    },
                },
            },
            orderBy: { name: "asc" },
            include: {
                _count: {
                    select: {
                        questions: {
                            where: {
                                exam: {
                                    subjectId,
                                    ...(year ? { year } : {}),
                                    ...(gradeLevel ? { gradeLevel } : {}),
                                },
                            },
                        },
                    },
                },
            },
        });

        res.json({
            subjectId,
            year,
            topics: topics.map((t) => ({
                id: t.id,
                name: t.name,
                gradeLevel: t.gradeLevel,
                subjectId: t.subjectId,
                questionCount: t._count.questions,
            })),
        });
    } catch (err) {
        console.error("Get student subject topics error:", err);
        res.status(500).json({ message: "Failed to load topics for subject" });
    }
};

// ── GET /api/student/questions ────────────────────────────────────────────────
export const getStudentFilteredQuestions = async (req, res) => {
    try {
        const studentId = req.user?.id;
        const rawGrade = req.query.gradeLevel || req.query.gradeId;
        const gradeLevel = rawGrade ? Number(rawGrade) : null;
        const { subjectId, topicId } = req.query;
        const year = req.query.year ? Number(req.query.year) : null;

        if (!subjectId) {
            return res.status(400).json({ message: "subjectId is required" });
        }
        if (!topicId && !year) {
            return res.status(400).json({ message: "Provide at least topicId or year" });
        }

        const [profile, accesses, questions] = await Promise.all([
            prisma.studentProfile.findUnique({
                where: { userId: studentId },
                select: { isPremium: true },
            }),
            prisma.studentExamAccess.findMany({
                where: { studentId, subjectId },
            }),
            prisma.examQuestion.findMany({
                where: {
                    ...(topicId ? { topicId } : {}),
                    exam: {
                        subjectId,
                        ...(gradeLevel ? { gradeLevel } : {}),
                        ...(year ? { year } : {}),
                    },
                },
                orderBy: [{ exam: { year: "desc" } }, { order: "asc" }],
                include: {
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
                },
            }),
        ]);

        const isGlobalPremium = Boolean(profile?.isPremium);
        const lockedExamIds = new Set();

        const accessibleQuestions = questions.filter((q) => {
            const allowed = hasExamAccess(q.exam, isGlobalPremium, accesses);
            if (!allowed) lockedExamIds.add(q.exam.id);
            return allowed;
        });

        res.json({
            filters: { gradeLevel, subjectId, topicId: topicId || null, year },
            totalCount: accessibleQuestions.length,
            lockedExamsCount: lockedExamIds.size,
            questions: accessibleQuestions,
        });
    } catch (err) {
        console.error("Get student filtered questions error:", err);
        res.status(500).json({ message: "Failed to load filtered questions" });
    }
};
