import { prisma } from "../../prisma.js";
import { getExamAccessState } from "../nationalExams/accessService.js";

/**
 * Parses either a single `year` or multi-value `years` (array or comma-separated string).
 * Returns { years: number[] | null, error: string | null }.
 */
export const parseYearsFilter = (rawYear, rawYears) => {
    const rawValues = [];

    if (rawYears !== undefined && rawYears !== null && rawYears !== "") {
        const list = Array.isArray(rawYears) ? rawYears : String(rawYears).split(",");
        for (const item of list) {
            const trimmed = String(item ?? "").trim();
            if (trimmed) rawValues.push(trimmed);
        }
    }

    if (rawValues.length === 0 && rawYear !== undefined && rawYear !== null && rawYear !== "") {
        rawValues.push(String(rawYear).trim());
    }

    if (rawValues.length === 0) {
        return { years: null, error: null };
    }

    const parsed = [];
    for (const val of rawValues) {
        const num = Number(val);
        if (!Number.isInteger(num) || num < 1900 || num > 2200) {
            return { years: null, error: `Invalid year value: "${val}". Expected integer year(s).` };
        }
        parsed.push(num);
    }

    const uniqueSorted = [...new Set(parsed)].sort((a, b) => b - a);
    return { years: uniqueSorted, error: null };
};

/**
 * Parses `page` (default 1) and `limit` (default 10, clamped 1..maxLimit).
 */
export const parsePagination = (rawPage, rawLimit, { defaultLimit = 10, maxLimit = 100 } = {}) => {
    const parsedPage =
        rawPage !== undefined && rawPage !== null && rawPage !== "" ? Number(rawPage) : 1;
    const parsedLimit =
        rawLimit !== undefined && rawLimit !== null && rawLimit !== ""
            ? Number(rawLimit)
            : defaultLimit;

    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
        return { error: "page must be a positive integer" };
    }
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
        return { error: "limit must be a positive integer" };
    }

    const page = parsedPage;
    const limit = Math.min(maxLimit, parsedLimit);
    return { page, limit, skip: (page - 1) * limit, error: null };
};

/**
 * Builds a Prisma `ExamQuestionWhereInput` restricted to questions the student can access,
 * so count() and findMany({ skip, take }) paginate strictly inside PostgreSQL.
 */
export const buildAccessibleQuestionWhere = async ({
    studentId,
    subjectId,
    gradeLevel = null,
    topicId = null,
    years = null,
}) => {
    const examWhere = {
        subjectId,
        ...(gradeLevel ? { gradeLevel } : {}),
        ...(years && years.length === 1
            ? { year: years[0] }
            : years && years.length > 1
              ? { year: { in: years } }
              : {}),
    };

    const matchingExams = await prisma.nationalExam.findMany({
        where: {
            ...examWhere,
            ...(topicId ? { questions: { some: { topicId } } } : {}),
        },
        select: {
            id: true,
            subjectId: true,
            gradeLevel: true,
            year: true,
            isPremium: true,
        },
    });

    const fullAccessExamIds = [];
    const previewClauses = [];
    let lockedExamsCount = 0;

    const accessStates = await Promise.all(
        matchingExams.map(async (exam) => ({
            exam,
            access: await getExamAccessState(studentId, exam),
        }))
    );

    for (const { exam, access } of accessStates) {
        if (access.fullAccess) {
            fullAccessExamIds.push(exam.id);
        } else if (access.accessType === "PREVIEW" && access.questionLimit > 0) {
            previewClauses.push({
                examId: exam.id,
                order: { lte: access.questionLimit },
            });
            // Preview exams still lock questions past the preview limit
            lockedExamsCount += 1;
        } else {
            lockedExamsCount += 1;
        }
    }

    const accessOr = [];
    if (fullAccessExamIds.length > 0) {
        accessOr.push({ examId: { in: fullAccessExamIds } });
    }
    if (previewClauses.length > 0) {
        accessOr.push(...previewClauses);
    }

    if (accessOr.length === 0) {
        return {
            accessibleWhere: null,
            lockedExamsCount,
            matchingExamsCount: matchingExams.length,
        };
    }

    return {
        accessibleWhere: {
            ...(topicId ? { topicId } : {}),
            OR: accessOr,
        },
        lockedExamsCount,
        matchingExamsCount: matchingExams.length,
    };
};

// ── GET /api/student/subjects/:subjectId/topics ───────────────────────────────
export const getStudentSubjectTopics = async (req, res) => {
    try {
        const { subjectId } = req.params;
        const { years, error: yearsError } = parseYearsFilter(req.query.year, req.query.years);
        if (yearsError) {
            return res.status(400).json({ message: yearsError });
        }

        const rawGrade = req.query.gradeLevel;
        const gradeLevel =
            rawGrade !== undefined && rawGrade !== null && rawGrade !== ""
                ? Number(rawGrade)
                : null;
        if (gradeLevel !== null && !Number.isInteger(gradeLevel)) {
            return res.status(400).json({ message: "gradeLevel must be a valid integer" });
        }

        const yearClause =
            years && years.length === 1
                ? { year: years[0] }
                : years && years.length > 1
                  ? { year: { in: years } }
                  : {};

        const topics = await prisma.examTopic.findMany({
            where: {
                subjectId,
                ...(gradeLevel ? { gradeLevel } : {}),
                questions: {
                    some: {
                        exam: {
                            subjectId,
                            ...yearClause,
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
                                    ...yearClause,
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
            year: years && years.length === 1 ? years[0] : null,
            years: years || [],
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
        const gradeLevel =
            rawGrade !== undefined && rawGrade !== null && rawGrade !== ""
                ? Number(rawGrade)
                : null;
        if (gradeLevel !== null && !Number.isInteger(gradeLevel)) {
            return res.status(400).json({ message: "gradeLevel must be a valid integer" });
        }

        const { subjectId, topicId } = req.query;
        const { years, error: yearsError } = parseYearsFilter(req.query.year, req.query.years);
        if (yearsError) {
            return res.status(400).json({ message: yearsError });
        }

        const pagination = parsePagination(req.query.page, req.query.limit, {
            defaultLimit: 10,
            maxLimit: 100,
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

        const { accessibleWhere, lockedExamsCount } = await buildAccessibleQuestionWhere({
            studentId,
            subjectId,
            gradeLevel,
            topicId: topicId || null,
            years,
        });

        if (!accessibleWhere) {
            return res.json({
                filters: {
                    gradeLevel,
                    subjectId,
                    topicId: topicId || null,
                    year: years && years.length === 1 ? years[0] : null,
                    years: years || [],
                },
                pagination: {
                    page: pagination.page,
                    limit: pagination.limit,
                    totalCount: 0,
                    totalPages: 0,
                    hasMore: false,
                },
                totalCount: 0,
                lockedExamsCount,
                questions: [],
            });
        }

        const [totalCount, questions] = await Promise.all([
            prisma.examQuestion.count({ where: accessibleWhere }),
            prisma.examQuestion.findMany({
                where: accessibleWhere,
                orderBy: [{ exam: { year: "desc" } }, { order: "asc" }],
                skip: pagination.skip,
                take: pagination.limit,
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

        const totalPages = Math.ceil(totalCount / pagination.limit);

        res.json({
            filters: {
                gradeLevel,
                subjectId,
                topicId: topicId || null,
                year: years && years.length === 1 ? years[0] : null,
                years: years || [],
            },
            pagination: {
                page: pagination.page,
                limit: pagination.limit,
                totalCount,
                totalPages,
                hasMore: pagination.page < totalPages,
            },
            totalCount,
            lockedExamsCount,
            questions,
        });
    } catch (err) {
        console.error("Get student filtered questions error:", err);
        res.status(500).json({ message: "Failed to load filtered questions" });
    }
};
