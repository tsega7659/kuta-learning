import { prisma } from "../../prisma.js";

export const PREVIEW_QUESTION_LIMIT = 5;

export const selectExamPricingRule = (exam, rules) => {
    const applicableRules = rules.filter(
        (rule) =>
            (rule.scopeLevel === "EXAM" && rule.examId === exam.id) ||
            (rule.scopeLevel === "SUBJECT" &&
                rule.subjectId === exam.subjectId &&
                (rule.gradeLevel === exam.gradeLevel || rule.gradeLevel === null)) ||
            (rule.scopeLevel === "GRADE" && rule.gradeLevel === exam.gradeLevel)
    );
    const priority = (rule) => {
        if (rule.scopeLevel === "EXAM") return 3;
        if (rule.scopeLevel === "SUBJECT" && rule.gradeLevel === exam.gradeLevel) return 2;
        if (rule.scopeLevel === "SUBJECT") return 1;
        return 0;
    };

    applicableRules.sort(
        (a, b) => priority(b) - priority(a) || b.updatedAt - a.updatedAt
    );
    return applicableRules[0] || null;
};

export const getExamPricingRule = async (exam, db = prisma) => {
    const rules = await db.examPricingRule.findMany({
        where: {
            isActive: true,
            OR: [
                { scopeLevel: "EXAM", examId: exam.id },
                {
                    scopeLevel: "SUBJECT",
                    subjectId: exam.subjectId,
                    OR: [{ gradeLevel: exam.gradeLevel }, { gradeLevel: null }],
                },
                { scopeLevel: "GRADE", gradeLevel: exam.gradeLevel },
            ],
        },
        orderBy: { updatedAt: "desc" },
    });
    return selectExamPricingRule(exam, rules);
};

export const getExamAccessState = async (studentId, exam, db = prisma) => {
    const rule = await getExamPricingRule(exam, db);
    const accessType = rule?.accessType || (exam.isPremium ? "PAID" : "FREE");
    const now = new Date();

    const [purchase, schoolAccess] = studentId
        ? await Promise.all([
              db.studentExamPurchase.findFirst({
                  where: { studentId, examId: exam.id, status: "PAID" },
                  orderBy: { paidAt: "desc" },
              }),
              db.studentExamAccess.findFirst({
                  where: {
                      studentId,
                      gradeLevel: exam.gradeLevel,
                      subjectId: exam.subjectId,
                      startYear: { lte: exam.year },
                      endYear: { gte: exam.year },
                      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                  },
              }),
          ])
        : [null, null];

    const fullAccess = accessType === "FREE" || Boolean(purchase || schoolAccess);
    return {
        accessType,
        fullAccess,
        questionLimit:
            !fullAccess && accessType === "PREVIEW" ? PREVIEW_QUESTION_LIMIT : null,
        includesShortNotes: Boolean(
            (purchase?.includesShortNotes || schoolAccess?.includeShortNotes) && fullAccess
        ),
        perExamPrice: rule?.perExamPrice ?? null,
        shortNotesPrice: rule?.shortNotesPrice ?? null,
    };
};

export const studentHasShortNotesAccess = async (
    studentId,
    subjectId,
    gradeLevel,
    db = prisma
) => {
    if (!studentId) return false;
    const now = new Date();
    const [schoolAccess, purchase] = await Promise.all([
        db.studentExamAccess.findFirst({
            where: {
                studentId,
                subjectId,
                gradeLevel,
                includeShortNotes: true,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            select: { id: true },
        }),
        db.studentExamPurchase.findFirst({
            where: {
                studentId,
                includesShortNotes: true,
                status: "PAID",
                exam: { subjectId, gradeLevel },
            },
            select: { id: true },
        }),
    ]);
    return Boolean(schoolAccess || purchase);
};
