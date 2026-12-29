import { prisma } from "../../prisma.js";

export const PREVIEW_QUESTION_LIMIT = 5;

const getMatchingShortNoteGrades = (gradeLevel) =>
    [9, 10, 11, 12].includes(gradeLevel) ? [gradeLevel, 12] : [gradeLevel];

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

export const selectSubjectPricingRule = (subjectId, gradeLevel, rules) => {
    const applicableRules = rules.filter(
        (rule) =>
            (rule.scopeLevel === "SUBJECT" &&
                rule.subjectId === subjectId &&
                (rule.gradeLevel === gradeLevel || rule.gradeLevel === null)) ||
            (rule.scopeLevel === "GRADE" && rule.gradeLevel === gradeLevel)
    );
    const priority = (rule) => {
        if (rule.scopeLevel === "SUBJECT" && rule.gradeLevel === gradeLevel) return 2;
        if (rule.scopeLevel === "SUBJECT") return 1;
        return 0;
    };

    applicableRules.sort(
        (a, b) => priority(b) - priority(a) || b.updatedAt - a.updatedAt
    );
    return applicableRules[0] || null;
};

export const selectGradePricingRule = (gradeLevel, rules) => {
    const gradeRules = rules.filter(
        (rule) => rule.scopeLevel === "GRADE" && rule.gradeLevel === gradeLevel
    );
    gradeRules.sort((a, b) => b.updatedAt - a.updatedAt);
    return gradeRules[0] || null;
};

export const selectShortNotesPricingRule = (subjectId, gradeLevel, rules) => {
    const matchingGrades = getMatchingShortNoteGrades(gradeLevel);
    const applicableRules = rules.filter(
        (rule) =>
            (rule.scopeLevel === "SUBJECT" &&
                rule.subjectId === subjectId &&
                (matchingGrades.includes(rule.gradeLevel) || rule.gradeLevel === null)) ||
            (rule.scopeLevel === "GRADE" && matchingGrades.includes(rule.gradeLevel))
    );
    const priority = (rule) => {
        if (rule.scopeLevel === "SUBJECT" && rule.gradeLevel === gradeLevel) return 4;
        if (rule.scopeLevel === "SUBJECT" && matchingGrades.includes(rule.gradeLevel)) return 3;
        if (rule.scopeLevel === "SUBJECT") return 2;
        if (rule.scopeLevel === "GRADE" && rule.gradeLevel === gradeLevel) return 1;
        return 0;
    };

    applicableRules.sort(
        (a, b) => priority(b) - priority(a) || b.updatedAt - a.updatedAt
    );
    return applicableRules[0] || null;
};

export const isShortNotesPaidFromRules = (subjectId, gradeLevel, rules) => {
    // Only an explicit SUBJECT rule can mark short notes PAID.
    // GRADE rules only provide default prices; short notes are FREE by default.
    const subjectOnlyRules = rules.filter((r) => r.scopeLevel === "SUBJECT");
    const rule = selectShortNotesPricingRule(subjectId, gradeLevel, subjectOnlyRules);
    if (!rule) return false;
    if (rule.shortNotesAccess) {
        return rule.shortNotesAccess === "PAID" || rule.shortNotesAccess === "PREVIEW";
    }
    return Number.isFinite(rule.shortNotesPrice) && rule.shortNotesPrice > 0;
};

export const getShortNotesAccessRequirement = async (subjectId, gradeLevel, db = prisma) => {
    const matchingGrades = getMatchingShortNoteGrades(gradeLevel);
    const rules = await db.examPricingRule.findMany({
        where: {
            isActive: true,
            OR: [
                {
                    scopeLevel: "SUBJECT",
                    subjectId,
                    OR: [{ gradeLevel: { in: matchingGrades } }, { gradeLevel: null }],
                },
                { scopeLevel: "GRADE", gradeLevel: { in: matchingGrades } },
            ],
        },
        orderBy: { updatedAt: "desc" },
    });
    return isShortNotesPaidFromRules(subjectId, gradeLevel, rules);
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

export const studentHasShortNotesAccess = async (
    studentId,
    subjectId,
    gradeLevel,
    db = prisma
) => {
    if (!studentId) return false;
    const now = new Date();
    const matchingGrades = getMatchingShortNoteGrades(gradeLevel);

    const [schoolAccess, purchase] = await Promise.all([
        db.studentExamAccess.findFirst({
            where: {
                studentId,
                subjectId,
                gradeLevel: { in: matchingGrades },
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
                OR: [
                    { exam: { subjectId, gradeLevel: { in: matchingGrades } } },
                    {
                        scopeLevel: "MULTI_EXAM",
                        subjectIds: { has: subjectId },
                        OR: [{ gradeLevel: { in: matchingGrades } }, { gradeLevel: null }],
                    },
                    {
                        scopeLevel: "SUBJECT",
                        AND: [
                            { OR: [{ subjectId }, { subjectIds: { has: subjectId } }] },
                            { OR: [{ gradeLevel: { in: matchingGrades } }, { gradeLevel: null }] },
                        ],
                    },
                    {
                        scopeLevel: "YEAR",
                        subjectIds: { has: subjectId },
                        OR: [{ gradeLevel: { in: matchingGrades } }, { gradeLevel: null }],
                    },
                    {
                        AND: [
                            { OR: [{ scopeLevel: "ALL_SUBJECTS" }, { allSubjects: true }] },
                            { OR: [{ gradeLevel: { in: matchingGrades } }, { gradeLevel: null }] },
                        ],
                    },
                ],
            },
            select: { id: true },
        }),
    ]);
    return Boolean(schoolAccess || purchase);
};

export const getExamAccessState = async (studentId, exam, db = prisma) => {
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

    // Access status comes ONLY from explicit EXAM or SUBJECT rules (or legacy exam.isPremium).
    // GRADE rules only provide DEFAULT PRICES and never force exams to become PAID.
    const statusRules = rules.filter(
        (r) => r.scopeLevel === "EXAM" || r.scopeLevel === "SUBJECT"
    );
    const statusRule = selectExamPricingRule(exam, statusRules);
    const examRule = rules.find((r) => r.scopeLevel === "EXAM" && r.examId === exam.id) || null;
    const subjectRule = selectSubjectPricingRule(
        exam.subjectId,
        exam.gradeLevel,
        rules.filter((r) => r.scopeLevel === "SUBJECT")
    );
    const gradeRule = selectGradePricingRule(exam.gradeLevel, rules);
    const accessType = statusRule?.accessType || (exam.isPremium ? "PAID" : "FREE");
    const now = new Date();

    const [purchase, schoolAccess] = studentId
        ? await Promise.all([
              db.studentExamPurchase.findFirst({
                  where: {
                      studentId,
                      status: "PAID",
                      OR: [
                          { examId: exam.id, includesExams: true },
                          {
                              includesExams: true,
                              OR: [
                                  { examIds: { has: exam.id } },
                                  {
                                      scopeLevel: "SUBJECT",
                                      AND: [
                                          {
                                              OR: [
                                                  { subjectId: exam.subjectId },
                                                  { subjectIds: { has: exam.subjectId } },
                                              ],
                                          },
                                          {
                                              OR: [
                                                  { gradeLevel: exam.gradeLevel },
                                                  { gradeLevel: null },
                                              ],
                                          },
                                      ],
                                  },
                                  {
                                      scopeLevel: "YEAR",
                                      AND: [
                                          { year: exam.year },
                                          {
                                              OR: [
                                                  { gradeLevel: exam.gradeLevel },
                                                  { gradeLevel: null },
                                              ],
                                          },
                                      ],
                                  },
                                  {
                                      AND: [
                                          {
                                              OR: [
                                                  { scopeLevel: "ALL_SUBJECTS" },
                                                  { allSubjects: true },
                                              ],
                                          },
                                          {
                                              OR: [
                                                  { gradeLevel: exam.gradeLevel },
                                                  { gradeLevel: null },
                                              ],
                                          },
                                      ],
                                  },
                              ],
                          },
                      ],
                  },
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

    const purchaseGrantsExam = Boolean(purchase) && purchase.includesExams !== false;
    const fullAccess = accessType === "FREE" || Boolean(purchaseGrantsExam || schoolAccess);

    let hasShortNotes = Boolean(purchase?.includesShortNotes || schoolAccess?.includeShortNotes);
    if (!hasShortNotes && studentId) {
        hasShortNotes = await studentHasShortNotesAccess(
            studentId,
            exam.subjectId,
            exam.gradeLevel,
            db
        );
    }

    const isPreview = accessType === "PREVIEW";
    return {
        accessType,
        fullAccess,
        questionLimit:
            !fullAccess && isPreview ? PREVIEW_QUESTION_LIMIT : null,
        includesShortNotes: Boolean(hasShortNotes),
        perExamPrice:
            examRule?.perExamPrice ??
            subjectRule?.perExamPrice ??
            (isPreview ? gradeRule?.previewPerExamPrice : null) ??
            gradeRule?.perExamPrice ??
            null,
        subjectExamsPrice:
            subjectRule?.subjectExamsPrice ??
            (isPreview ? gradeRule?.previewSubjectExamsPrice : null) ??
            gradeRule?.subjectExamsPrice ??
            null,
        yearExamsPrice:
            (isPreview ? gradeRule?.previewYearExamsPrice : null) ??
            gradeRule?.yearExamsPrice ??
            null,
        allSubjectsExamPrice:
            (isPreview ? gradeRule?.previewAllSubjectsExamPrice : null) ??
            gradeRule?.allSubjectsExamPrice ??
            null,
        shortNotesPrice:
            subjectRule?.shortNotesPrice ?? gradeRule?.shortNotesPrice ?? null,
        allShortNotesPrice: gradeRule?.allShortNotesPrice ?? null,
    };
};
