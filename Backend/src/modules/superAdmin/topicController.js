import { prisma } from "../../prisma.js";

const normalizeTopicName = (name) =>
    String(name || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");

// ── GET /api/super-admin/alignment/exams ──────────────────────────────────────
export const getAlignmentExams = async (req, res) => {
    try {
        const { gradeLevel, subjectId, status, topicId, year } = req.query;

        const exams = await prisma.nationalExam.findMany({
            where: {
                ...(gradeLevel ? { gradeLevel: Number(gradeLevel) } : {}),
                ...(subjectId ? { subjectId } : {}),
                ...(year ? { year: Number(year) } : {}),
                ...(topicId ? { questions: { some: { topicId } } } : {}),
            },
            orderBy: [{ gradeLevel: "asc" }, { year: "desc" }],
            include: {
                subject: { select: { id: true, name: true, code: true } },
                questions: { select: { id: true, topicId: true } },
            },
        });

        let formatted = exams.map((exam) => {
            const totalQuestions = exam.questions.length;
            const taggedCount = exam.questions.filter((q) => q.topicId !== null).length;
            const untaggedCount = totalQuestions - taggedCount;
            const topicIds = Array.from(
                new Set(exam.questions.map((q) => q.topicId).filter(Boolean))
            );
            let alignmentStatus = "UNTAGGED";
            if (totalQuestions > 0 && taggedCount === totalQuestions) {
                alignmentStatus = "FULLY_TAGGED";
            } else if (taggedCount > 0) {
                alignmentStatus = "IN_PROGRESS";
            }

            return {
                id: exam.id,
                title: exam.title,
                year: exam.year,
                gradeLevel: exam.gradeLevel,
                stream: exam.stream,
                subject: exam.subject,
                topicIds,
                totalQuestions,
                taggedCount,
                untaggedCount,
                alignmentStatus,
            };
        });

        if (status && ["UNTAGGED", "IN_PROGRESS", "FULLY_TAGGED"].includes(status)) {
            formatted = formatted.filter((e) => e.alignmentStatus === status);
        }

        res.json({ exams: formatted });
    } catch (err) {
        console.error("Get alignment exams error:", err);
        res.status(500).json({ message: "Failed to load exam alignment queue" });
    }
};

// ── GET /api/super-admin/topics ───────────────────────────────────────────────
export const getTopics = async (req, res) => {
    try {
        const { gradeLevel, subjectId } = req.query;

        const topics = await prisma.examTopic.findMany({
            where: {
                ...(gradeLevel ? { gradeLevel: Number(gradeLevel) } : {}),
                ...(subjectId ? { subjectId } : {}),
            },
            orderBy: [{ name: "asc" }],
            include: {
                subject: { select: { id: true, name: true, code: true } },
                _count: { select: { questions: true, notes: true } },
            },
        });

        res.json({
            topics: topics.map((t) => ({
                id: t.id,
                name: t.name,
                normalizedName: t.normalizedName,
                gradeLevel: t.gradeLevel,
                subjectId: t.subjectId,
                subject: t.subject,
                questionCount: t._count.questions,
                shortNotesCount: t._count.notes,
                createdAt: t.createdAt,
            })),
        });
    } catch (err) {
        console.error("Get topics error:", err);
        res.status(500).json({ message: "Failed to load topics" });
    }
};

// ── POST /api/super-admin/topics ──────────────────────────────────────────────
export const createTopic = async (req, res) => {
    try {
        const { name, gradeLevel, subjectId } = req.body;
        const parsedGrade = Number(gradeLevel);
        const trimmedName = String(name || "").trim();
        const normalizedName = normalizeTopicName(trimmedName);

        if (!trimmedName || !parsedGrade || !subjectId) {
            return res
                .status(400)
                .json({ message: "name, gradeLevel, and subjectId are required" });
        }

        const existing = await prisma.examTopic.findUnique({
            where: {
                gradeLevel_subjectId_normalizedName: {
                    gradeLevel: parsedGrade,
                    subjectId,
                    normalizedName,
                },
            },
        });

        if (existing) {
            return res.status(200).json({ message: "Topic already exists", topic: existing });
        }

        const topic = await prisma.examTopic.create({
            data: {
                name: trimmedName,
                normalizedName,
                gradeLevel: parsedGrade,
                subjectId,
            },
        });

        res.status(201).json({ message: "Topic created", topic });
    } catch (err) {
        console.error("Create topic error:", err);
        res.status(500).json({ message: "Failed to create topic" });
    }
};

// ── PATCH /api/super-admin/topics/:id ─────────────────────────────────────────
export const updateTopic = async (req, res) => {
    try {
        const { id } = req.params;
        const trimmedName = String(req.body?.name || "").trim();
        const normalizedName = normalizeTopicName(trimmedName);

        if (!trimmedName) {
            return res.status(400).json({ message: "Topic name is required" });
        }

        const current = await prisma.examTopic.findUnique({ where: { id } });
        if (!current) return res.status(404).json({ message: "Topic not found" });

        // Check if another topic in the same grade+subject already has this normalizedName -> merge
        const target = await prisma.examTopic.findUnique({
            where: {
                gradeLevel_subjectId_normalizedName: {
                    gradeLevel: current.gradeLevel,
                    subjectId: current.subjectId,
                    normalizedName,
                },
            },
        });

        if (target && target.id !== current.id) {
            await prisma.$transaction(async (tx) => {
                await tx.examQuestion.updateMany({
                    where: { topicId: current.id },
                    data: { topicId: target.id },
                });
                await tx.shortNote.updateMany({
                    where: { topicId: current.id },
                    data: { topicId: target.id },
                });
                await tx.customExamAttempt.updateMany({
                    where: { topicId: current.id },
                    data: { topicId: target.id },
                });
                await tx.examTopic.delete({ where: { id: current.id } });
            });
            return res.json({ message: `Merged into "${target.name}"`, topic: target, merged: true });
        }

        const updated = await prisma.examTopic.update({
            where: { id },
            data: { name: trimmedName, normalizedName },
        });

        res.json({ message: "Topic updated", topic: updated });
    } catch (err) {
        console.error("Update topic error:", err);
        res.status(500).json({ message: "Failed to update topic" });
    }
};

// ── DELETE /api/super-admin/topics/:id ────────────────────────────────────────
export const deleteTopic = async (req, res) => {
    try {
        const { id } = req.params;
        await prisma.examTopic.delete({ where: { id } });
        res.json({ message: "Topic deleted" });
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ message: "Topic not found" });
        }
        console.error("Delete topic error:", err);
        res.status(500).json({ message: "Failed to delete topic" });
    }
};

// ── GET /api/super-admin/exams/:examId/questions ──────────────────────────────
export const getExamQuestionsForAlignment = async (req, res) => {
    try {
        const { examId } = req.params;

        const exam = await prisma.nationalExam.findUnique({
            where: { id: examId },
            include: {
                subject: { select: { id: true, name: true, code: true } },
                questions: {
                    orderBy: { order: "asc" },
                    include: {
                        topic: { select: { id: true, name: true } },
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
                },
            },
        });

        if (!exam) return res.status(404).json({ message: "Exam not found" });

        const totalQuestions = exam.questions.length;
        const taggedCount = exam.questions.filter((q) => q.topicId !== null).length;

        res.json({
            exam: {
                id: exam.id,
                title: exam.title,
                year: exam.year,
                gradeLevel: exam.gradeLevel,
                stream: exam.stream,
                subject: exam.subject,
            },
            summary: {
                totalQuestions,
                taggedCount,
                untaggedCount: totalQuestions - taggedCount,
            },
            questions: exam.questions,
        });
    } catch (err) {
        console.error("Get exam questions error:", err);
        res.status(500).json({ message: "Failed to load exam questions" });
    }
};

// ── PATCH /api/super-admin/questions/:questionId/topic ────────────────────────
export const assignQuestionTopic = async (req, res) => {
    try {
        const { questionId } = req.params;
        const { topicId, topicName } = req.body;

        const question = await prisma.examQuestion.findUnique({
            where: { id: questionId },
            include: { exam: { select: { gradeLevel: true, subjectId: true } } },
        });
        if (!question) return res.status(404).json({ message: "Question not found" });

        let resolvedTopicId = topicId || null;

        if (!resolvedTopicId && topicName && String(topicName).trim()) {
            const trimmed = String(topicName).trim();
            const normalizedName = normalizeTopicName(trimmed);
            const topic = await prisma.examTopic.upsert({
                where: {
                    gradeLevel_subjectId_normalizedName: {
                        gradeLevel: question.exam.gradeLevel,
                        subjectId: question.exam.subjectId,
                        normalizedName,
                    },
                },
                update: {},
                create: {
                    name: trimmed,
                    normalizedName,
                    gradeLevel: question.exam.gradeLevel,
                    subjectId: question.exam.subjectId,
                },
            });
            resolvedTopicId = topic.id;
        }

        const updated = await prisma.examQuestion.update({
            where: { id: questionId },
            data: { topicId: resolvedTopicId },
            include: { topic: { select: { id: true, name: true } } },
        });

        res.json({ message: "Question topic updated", question: updated });
    } catch (err) {
        console.error("Assign question topic error:", err);
        res.status(500).json({ message: "Failed to assign topic" });
    }
};

// ── PATCH /api/super-admin/questions/bulk-topic ───────────────────────────────
export const bulkAssignQuestionTopic = async (req, res) => {
    try {
        const { questionIds, topicId } = req.body;

        if (!Array.isArray(questionIds) || questionIds.length === 0) {
            return res.status(400).json({ message: "questionIds array is required" });
        }

        const result = await prisma.examQuestion.updateMany({
            where: { id: { in: questionIds } },
            data: { topicId: topicId || null },
        });

        res.json({
            message: `Updated ${result.count} questions`,
            updatedCount: result.count,
        });
    } catch (err) {
        console.error("Bulk assign topic error:", err);
        res.status(500).json({ message: "Failed to bulk assign topic" });
    }
};
