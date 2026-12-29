import { prisma } from "../../prisma.js";
import {
    getExamAccessState,
    isShortNotesPaidFromRules,
    selectGradePricingRule,
    selectShortNotesPricingRule,
    selectSubjectPricingRule,
    studentHasShortNotesAccess,
} from "./accessService.js";

const uniqueStrings = (list = []) =>
    [...new Set((Array.isArray(list) ? list : []).map((x) => String(x || "").trim()).filter(Boolean))];

const sameStringSet = (a = [], b = []) => {
    const left = uniqueStrings(a).sort();
    const right = uniqueStrings(b).sort();
    return left.length === right.length && left.every((val, idx) => val === right[idx]);
};

export class PurchaseError extends Error {
    constructor(status, message, extra = {}) {
        super(message);
        this.status = status;
        this.extra = extra;
    }
}

export const resolveStudentPurchaseContext = async (studentId, rawGrade, rawStream, db = prisma) => {
    let gradeLevel =
        rawGrade !== undefined && rawGrade !== null && rawGrade !== ""
            ? Number(rawGrade)
            : null;
    let stream = rawStream ? String(rawStream).toUpperCase() : null;

    if (!gradeLevel || !stream) {
        const profile = await db.studentProfile.findUnique({
            where: { userId: studentId },
            select: { gradeLevel: true, stream: true },
        });
        if (!gradeLevel) gradeLevel = profile?.gradeLevel ?? null;
        if (!stream) stream = profile?.stream ?? null;
    }

    return {
        gradeLevel: Number.isInteger(gradeLevel) ? gradeLevel : 12,
        stream: stream || "NATURAL",
    };
};

const loadActivePricingRules = (db = prisma) =>
    db.examPricingRule.findMany({
        where: { isActive: true },
        orderBy: { updatedAt: "desc" },
    });

const computeSubjectExamBundle = async (studentId, subjectId, gradeLevel, stream, activeRules, db = prisma) => {
    const exams = await db.nationalExam.findMany({
        where: {
            subjectId,
            gradeLevel,
            ...(stream
                ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] }
                : {}),
        },
        select: {
            id: true,
            title: true,
            subjectId: true,
            gradeLevel: true,
            year: true,
            isPremium: true,
        },
    });

    const states = await Promise.all(
        exams.map(async (exam) => ({
            exam,
            access: await getExamAccessState(studentId, exam, db),
        }))
    );

    const unpaidPaidExams = states.filter(
        ({ access }) => access.accessType !== "FREE" && !access.fullAccess
    );
    const subjectRule = selectSubjectPricingRule(subjectId, gradeLevel, activeRules);
    const gradeRule = selectGradePricingRule(gradeLevel, activeRules);
    const resolvedSubjectExamsPrice = Number.isFinite(subjectRule?.subjectExamsPrice)
        ? subjectRule.subjectExamsPrice
        : Number.isFinite(gradeRule?.subjectExamsPrice)
          ? gradeRule.subjectExamsPrice
          : null;

    if (unpaidPaidExams.length === 0) {
        return {
            hasUnpaidExams: false,
            unpaidExamCount: 0,
            price: 0,
            explicitPrice: resolvedSubjectExamsPrice,
        };
    }

    if (Number.isFinite(resolvedSubjectExamsPrice)) {
        return {
            hasUnpaidExams: true,
            unpaidExamCount: unpaidPaidExams.length,
            price: resolvedSubjectExamsPrice,
            explicitPrice: resolvedSubjectExamsPrice,
        };
    }

    const everyUnpaidExamPriced = unpaidPaidExams.every(({ access }) =>
        Number.isFinite(access.perExamPrice)
    );
    const fallbackSum = everyUnpaidExamPriced
        ? unpaidPaidExams.reduce((sum, { access }) => sum + access.perExamPrice, 0)
        : null;

    return {
        hasUnpaidExams: true,
        unpaidExamCount: unpaidPaidExams.length,
        price: fallbackSum,
        explicitPrice: null,
    };
};

const getGradeSubjects = (gradeLevel, stream, db = prisma) =>
    db.examSubject.findMany({
        where: {
            gradeLevels: { has: gradeLevel },
            ...(stream
                ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] }
                : {}),
        },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        select: { id: true, name: true, code: true, stream: true, gradeLevels: true },
    });

export const getExamBundleSummary = async (studentId, subjectId, gradeLevel, stream, db = prisma) => {
    const [activeRules, subjects, pendingPurchases, hasNotesAccess] = await Promise.all([
        loadActivePricingRules(db),
        getGradeSubjects(gradeLevel, stream, db),
        studentId
            ? db.studentExamPurchase.findMany({
                  where: { studentId, status: "PENDING" },
                  select: {
                      id: true,
                      scopeLevel: true,
                      subjectId: true,
                      subjectIds: true,
                      allSubjects: true,
                      gradeLevel: true,
                      includesExams: true,
                      includesShortNotes: true,
                      amount: true,
                  },
              })
            : [],
        studentId && subjectId
            ? studentHasShortNotesAccess(studentId, subjectId, gradeLevel, db)
            : false,
    ]);

    const subjectRule = subjectId ? selectSubjectPricingRule(subjectId, gradeLevel, activeRules) : null;
    const gradeRule = selectGradePricingRule(gradeLevel, activeRules);
    const subjectExamBundle = subjectId
        ? await computeSubjectExamBundle(
              studentId,
              subjectId,
              gradeLevel,
              stream,
              activeRules,
              db
          )
        : null;

    const allSubjectExamBundles = await Promise.all(
        subjects.map((sub) =>
            computeSubjectExamBundle(studentId, sub.id, gradeLevel, stream, activeRules, db)
        )
    );
    const unpaidSubjectsForExams = allSubjectExamBundles.filter((b) => b.hasUnpaidExams);
    const allSubjectsExamFallback =
        unpaidSubjectsForExams.length > 0 &&
        unpaidSubjectsForExams.every((b) => Number.isFinite(b.price))
            ? unpaidSubjectsForExams.reduce((sum, b) => sum + b.price, 0)
            : unpaidSubjectsForExams.length === 0
              ? 0
              : null;

    const allSubjectsShortNotesStates = await Promise.all(
        subjects.map(async (sub) => {
            const rule = selectShortNotesPricingRule(sub.id, gradeLevel, activeRules);
            const isPaidNotes = isShortNotesPaidFromRules(sub.id, gradeLevel, activeRules);
            const unlocked = !isPaidNotes || (studentId
                ? await studentHasShortNotesAccess(studentId, sub.id, gradeLevel, db)
                : false);
            return {
                subjectId: sub.id,
                unlocked,
                price: rule?.shortNotesPrice ?? null,
            };
        })
    );
    const lockedNoteSubjects = allSubjectsShortNotesStates.filter((s) => !s.unlocked);
    const allShortNotesFallback =
        lockedNoteSubjects.length > 0 &&
        lockedNoteSubjects.every((s) => Number.isFinite(s.price))
            ? lockedNoteSubjects.reduce((sum, s) => sum + s.price, 0)
            : lockedNoteSubjects.length === 0
              ? 0
              : null;

    const pendingSubjectPurchase = subjectId
        ? pendingPurchases.find(
              (p) =>
                  p.scopeLevel === "SUBJECT" &&
                  p.includesExams &&
                  (p.gradeLevel === gradeLevel || p.gradeLevel === null) &&
                  (p.subjectId === subjectId || (p.subjectIds || []).includes(subjectId))
          )
        : null;
    const pendingAllSubjectsPurchase = pendingPurchases.find(
        (p) =>
            (p.scopeLevel === "ALL_SUBJECTS" || p.allSubjects) &&
            p.includesExams &&
            (p.gradeLevel === gradeLevel || p.gradeLevel === null)
    );

    return {
        subjectBundle: subjectId && subjectExamBundle
            ? {
                  subjectId,
                  gradeLevel,
                  hasAllExamsUnlocked: !subjectExamBundle.hasUnpaidExams,
                  unpaidExamCount: subjectExamBundle.unpaidExamCount,
                  examsPrice: subjectExamBundle.price,
                  hasShortNotesUnlocked: hasNotesAccess,
                  shortNotesPrice: subjectRule?.shortNotesPrice ?? null,
                  pendingPurchaseId: pendingSubjectPurchase?.id || null,
              }
            : null,
        allSubjectsBundle: {
            gradeLevel,
            totalSubjects: subjects.length,
            unpaidSubjectsCount: unpaidSubjectsForExams.length,
            hasAllExamsUnlocked: unpaidSubjectsForExams.length === 0,
            examsPrice: Number.isFinite(gradeRule?.allSubjectsExamPrice)
                ? gradeRule.allSubjectsExamPrice
                : allSubjectsExamFallback,
            hasAllShortNotesUnlocked: lockedNoteSubjects.length === 0,
            shortNotesPrice: Number.isFinite(gradeRule?.allShortNotesPrice)
                ? gradeRule.allShortNotesPrice
                : allShortNotesFallback,
            pendingPurchaseId: pendingAllSubjectsPurchase?.id || null,
        },
    };
};

export const getShortNotesPricingSummary = async (studentId, gradeLevel, stream, db = prisma) => {
    const pricingGrade = [9, 10, 11, 12].includes(gradeLevel) ? 12 : gradeLevel;
    const curriculumGrades = pricingGrade === 12 ? [9, 10, 11, 12] : [pricingGrade];

    const [activeRules, subjects, pendingPurchases] = await Promise.all([
        loadActivePricingRules(db),
        db.examSubject.findMany({
            where: {
                gradeLevels: { hasSome: curriculumGrades },
                ...(stream
                    ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] }
                    : {}),
            },
            orderBy: [{ order: "asc" }, { name: "asc" }],
            select: {
                id: true,
                name: true,
                code: true,
                gradeLevels: true,
            },
        }),
        studentId
            ? db.studentExamPurchase.findMany({
                  where: {
                      studentId,
                      status: "PENDING",
                      includesShortNotes: true,
                  },
                  select: {
                      id: true,
                      scopeLevel: true,
                      subjectId: true,
                      subjectIds: true,
                      allSubjects: true,
                      gradeLevel: true,
                      amount: true,
                  },
              })
            : [],
    ]);

    const gradeRule = selectGradePricingRule(pricingGrade, activeRules);

    const subjectRows = await Promise.all(
        subjects.map(async (sub) => {
            const isPaidNotes = isShortNotesPaidFromRules(sub.id, gradeLevel, activeRules);
            const hasAccess =
                !isPaidNotes ||
                (await studentHasShortNotesAccess(studentId, sub.id, gradeLevel, db));
            const rule = selectShortNotesPricingRule(sub.id, pricingGrade, activeRules);
            const pendingPurchase = pendingPurchases.find(
                (p) =>
                    p.scopeLevel === "SUBJECT" &&
                    (p.subjectId === sub.id || (p.subjectIds || []).includes(sub.id)) &&
                    (p.gradeLevel === pricingGrade || p.gradeLevel === null)
            );
            return {
                subjectId: sub.id,
                name: sub.name,
                code: sub.code,
                hasPremiumNotes: isPaidNotes,
                hasAccess,
                shortNotesPrice: rule?.shortNotesPrice ?? null,
                pendingPurchaseId: pendingPurchase?.id || null,
            };
        })
    );

    const lockedSubjects = subjectRows.filter((s) => !s.hasAccess);
    const sumFallback =
        lockedSubjects.length > 0 && lockedSubjects.every((s) => Number.isFinite(s.shortNotesPrice))
            ? lockedSubjects.reduce((sum, s) => sum + s.shortNotesPrice, 0)
            : lockedSubjects.length === 0
              ? 0
              : null;

    const pendingAllSubjects = pendingPurchases.find(
        (p) =>
            (p.scopeLevel === "ALL_SUBJECTS" || p.allSubjects) &&
            (p.gradeLevel === pricingGrade || p.gradeLevel === null)
    );

    return {
        gradeLevel: pricingGrade,
        subjects: subjectRows,
        hasAllSubjectsAccess: lockedSubjects.length === 0,
        lockedSubjectsCount: lockedSubjects.length,
        allShortNotesPrice: Number.isFinite(gradeRule?.allShortNotesPrice)
            ? gradeRule.allShortNotesPrice
            : sumFallback,
        pendingAllSubjectsPurchaseId: pendingAllSubjects?.id || null,
        pendingPurchases,
    };
};

export const getExamYearsSummary = async (studentId, gradeLevel, stream, db = prisma) => {
    const [activeRules, exams, pendingYearPurchases] = await Promise.all([
        loadActivePricingRules(db),
        db.nationalExam.findMany({
            where: {
                gradeLevel,
                ...(stream ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] } : {}),
            },
            orderBy: [{ year: "desc" }, { order: "asc" }],
            include: {
                subject: { select: { id: true, name: true, code: true } },
            },
        }),
        studentId
            ? db.studentExamPurchase.findMany({
                  where: {
                      studentId,
                      status: "PENDING",
                      scopeLevel: "YEAR",
                      includesExams: true,
                      OR: [{ gradeLevel }, { gradeLevel: null }],
                  },
                  select: { id: true, year: true },
              })
            : [],
    ]);

    const gradeRule = selectGradePricingRule(gradeLevel, activeRules);
    const examsWithAccess = await Promise.all(
        exams.map(async (exam) => ({
            exam,
            access: await getExamAccessState(studentId, exam, db),
        }))
    );

    const byYear = new Map();
    for (const entry of examsWithAccess) {
        const y = entry.exam.year;
        if (!byYear.has(y)) byYear.set(y, []);
        byYear.get(y).push(entry);
    }

    const years = Array.from(byYear.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([year, entries]) => {
            const unpaid = entries.filter(
                ({ access }) => access.accessType !== "FREE" && !access.fullAccess
            );
            const allPriced = unpaid.every(({ access }) => Number.isFinite(access.perExamPrice));
            const fallbackSum = allPriced
                ? unpaid.reduce((sum, { access }) => sum + access.perExamPrice, 0)
                : null;
            const pendingPurchase = pendingYearPurchases.find((p) => p.year === year);

            return {
                year,
                gradeLevel,
                totalExams: entries.length,
                subjectsCount: new Set(entries.map(({ exam }) => exam.subjectId)).size,
                unpaidExamsCount: unpaid.length,
                hasAllExamsUnlocked: unpaid.length === 0,
                yearExamsPrice:
                    unpaid.length === 0
                        ? 0
                        : Number.isFinite(gradeRule?.yearExamsPrice)
                          ? gradeRule.yearExamsPrice
                          : fallbackSum,
                pendingPurchaseId: pendingPurchase?.id || null,
            };
        });

    return {
        gradeLevel,
        years,
    };
};

const purchaseInclude = {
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
};

export const createStudentPurchaseRequest = async (
    {
        studentId,
        scope,
        examId = null,
        examIds = [],
        subjectId = null,
        subjectIds = [],
        year: rawYear = null,
        gradeLevel: rawGrade = null,
        stream: rawStream = null,
        includesExams = true,
        includesShortNotes = false,
        paymentMethod = "CHAPA",
        paymentReference = null,
        paymentNotes = null,
    },
    db = prisma
) => {
    const normalizedPaymentMethod = String(paymentMethod || "CHAPA").toUpperCase();
    if (!["CHAPA", "SCREENSHOT"].includes(normalizedPaymentMethod)) {
        throw new PurchaseError(400, "paymentMethod must be CHAPA or SCREENSHOT");
    }
    const cleanPaymentReference =
        typeof paymentReference === "string" && paymentReference.trim()
            ? paymentReference.trim().slice(0, 120)
            : null;
    const cleanPaymentNotes =
        typeof paymentNotes === "string" && paymentNotes.trim()
            ? paymentNotes.trim().slice(0, 500)
            : null;
    const paymentMeta = {
        paymentMethod: normalizedPaymentMethod,
        paymentReference: cleanPaymentReference,
        paymentNotes: cleanPaymentNotes,
    };
    if (typeof includesExams !== "boolean") {
        throw new PurchaseError(400, "includesExams must be a boolean");
    }
    if (typeof includesShortNotes !== "boolean") {
        throw new PurchaseError(400, "includesShortNotes must be a boolean");
    }
    if (!includesExams && !includesShortNotes) {
        throw new PurchaseError(400, "Select exams, short notes, or both to purchase");
    }

    const normalizedScope = String(scope || "EXAM").toUpperCase();
    if (!["EXAM", "MULTI_EXAM", "SUBJECT", "YEAR", "ALL_SUBJECTS"].includes(normalizedScope)) {
        throw new PurchaseError(
            400,
            "scope must be EXAM, MULTI_EXAM, SUBJECT, YEAR, or ALL_SUBJECTS"
        );
    }

    const { gradeLevel, stream } = await resolveStudentPurchaseContext(
        studentId,
        rawGrade,
        rawStream,
        db
    );
    const activeRules = await loadActivePricingRules(db);

    // 1. Single exam purchase (legacy path)
    if (normalizedScope === "EXAM") {
        if (!examId) throw new PurchaseError(400, "examId is required for EXAM purchase");
        const exam = await db.nationalExam.findUnique({ where: { id: examId } });
        if (!exam) throw new PurchaseError(404, "National exam not found");

        const access = await getExamAccessState(studentId, exam, db);
        if (access.accessType === "FREE" && !includesShortNotes) {
            throw new PurchaseError(400, "Free exams do not require a purchase");
        }
        if (access.includesShortNotes && includesShortNotes && access.fullAccess) {
            throw new PurchaseError(409, "Short notes are already included in your access");
        }
        if (access.fullAccess && !includesShortNotes) {
            throw new PurchaseError(409, "You already have access to this exam");
        }

        const existingPending = await db.studentExamPurchase.findFirst({
            where: {
                studentId,
                examId,
                status: "PENDING",
                includesShortNotes,
            },
            select: { id: true },
        });
        if (existingPending) {
            throw new PurchaseError(409, "A matching purchase is already pending", {
                purchaseId: existingPending.id,
            });
        }

        const isPaidNotes = isShortNotesPaidFromRules(exam.subjectId, exam.gradeLevel, activeRules);
        const notesRule = selectShortNotesPricingRule(exam.subjectId, exam.gradeLevel, activeRules);
        const effectiveNotesPrice = notesRule?.shortNotesPrice ?? access.shortNotesPrice;
        const chargeNotes = Boolean(includesShortNotes && isPaidNotes && !access.includesShortNotes);

        if (chargeNotes && !Number.isFinite(effectiveNotesPrice)) {
            throw new PurchaseError(409, "Short notes pricing is not configured for this exam");
        }
        if (!access.fullAccess && includesExams && !Number.isFinite(access.perExamPrice)) {
            throw new PurchaseError(409, "Exam pricing is not configured for this exam");
        }

        const amount =
            (access.fullAccess || !includesExams ? 0 : access.perExamPrice) +
            (chargeNotes ? effectiveNotesPrice : 0);

        const purchase = await db.studentExamPurchase.create({
            data: {
                studentId,
                scopeLevel: "EXAM",
                examId,
                subjectId: exam.subjectId,
                gradeLevel: exam.gradeLevel,
                examIds: [examId],
                subjectIds: includesShortNotes ? [exam.subjectId] : [],
                allSubjects: false,
                includesExams,
                includesShortNotes,
                amount,
                ...paymentMeta,
            },
            include: purchaseInclude,
        });

        return { purchase };
    }

    // 2. Multi-exam selection
    if (normalizedScope === "MULTI_EXAM") {
        const cleanExamIds = uniqueStrings(examIds);
        if (cleanExamIds.length === 0) {
            throw new PurchaseError(400, "Select at least one exam to purchase");
        }

        const exams = await db.nationalExam.findMany({
            where: { id: { in: cleanExamIds } },
        });
        if (exams.length !== cleanExamIds.length) {
            throw new PurchaseError(404, "One or more selected national exams were not found");
        }

        const examAccessPairs = await Promise.all(
            exams.map(async (exam) => ({
                exam,
                access: await getExamAccessState(studentId, exam, db),
            }))
        );

        const chargeableExams = includesExams
            ? examAccessPairs.filter(
                  ({ access }) => access.accessType !== "FREE" && !access.fullAccess
              )
            : [];

        let shortNotesTargets = [];
        if (includesShortNotes) {
            const seenSubjectGrades = new Set();
            for (const { exam, access } of examAccessPairs) {
                const key = `${exam.subjectId}:${exam.gradeLevel}`;
                if (seenSubjectGrades.has(key)) continue;
                seenSubjectGrades.add(key);

                const isPaidNotes = isShortNotesPaidFromRules(
                    exam.subjectId,
                    exam.gradeLevel,
                    activeRules
                );
                if (!isPaidNotes) continue;

                const alreadyUnlocked = await studentHasShortNotesAccess(
                    studentId,
                    exam.subjectId,
                    exam.gradeLevel,
                    db
                );
                if (!alreadyUnlocked) {
                    const notesRule = selectShortNotesPricingRule(
                        exam.subjectId,
                        exam.gradeLevel,
                        activeRules
                    );
                    const effectivePrice = notesRule?.shortNotesPrice ?? access.shortNotesPrice;
                    if (!Number.isFinite(effectivePrice)) {
                        throw new PurchaseError(
                            409,
                            `Short notes pricing is not configured for ${exam.title}`
                        );
                    }
                    shortNotesTargets.push({
                        subjectId: exam.subjectId,
                        gradeLevel: exam.gradeLevel,
                        price: effectivePrice,
                    });
                }
            }
        }

        if (chargeableExams.length === 0 && shortNotesTargets.length === 0) {
            throw new PurchaseError(409, "All selected exams and notes are already unlocked or free");
        }

        for (const { exam, access } of chargeableExams) {
            if (!Number.isFinite(access.perExamPrice)) {
                throw new PurchaseError(409, `Exam pricing is not configured for ${exam.title}`);
            }
        }

        const targetExamIds = chargeableExams.map(({ exam }) => exam.id);
        const targetSubjectIds = uniqueStrings(shortNotesTargets.map((t) => t.subjectId));

        const pendingList = await db.studentExamPurchase.findMany({
            where: {
                studentId,
                status: "PENDING",
                scopeLevel: "MULTI_EXAM",
                includesExams: targetExamIds.length > 0,
                includesShortNotes: targetSubjectIds.length > 0,
            },
            select: { id: true, examIds: true, subjectIds: true },
        });
        const duplicate = pendingList.find(
            (p) =>
                sameStringSet(p.examIds, targetExamIds) &&
                sameStringSet(p.subjectIds, targetSubjectIds)
        );
        if (duplicate) {
            throw new PurchaseError(409, "A matching multi-exam purchase is already pending", {
                purchaseId: duplicate.id,
            });
        }

        const amount =
            chargeableExams.reduce((sum, { access }) => sum + access.perExamPrice, 0) +
            shortNotesTargets.reduce((sum, t) => sum + t.price, 0);

        const distinctGrades = uniqueStrings(exams.map((e) => String(e.gradeLevel)));
        const resolvedGrade = distinctGrades.length === 1 ? Number(distinctGrades[0]) : gradeLevel;

        const purchase = await db.studentExamPurchase.create({
            data: {
                studentId,
                scopeLevel: "MULTI_EXAM",
                gradeLevel: resolvedGrade,
                examIds: targetExamIds,
                subjectIds: targetSubjectIds,
                allSubjects: false,
                includesExams: targetExamIds.length > 0,
                includesShortNotes: targetSubjectIds.length > 0,
                amount,
                ...paymentMeta,
            },
            include: purchaseInclude,
        });

        return { purchase };
    }

    // 3. One or more Subject bundles (exams and/or short notes)
    if (normalizedScope === "SUBJECT") {
        const cleanSubjectIds = uniqueStrings(
            subjectIds?.length ? subjectIds : subjectId ? [subjectId] : []
        );
        if (cleanSubjectIds.length === 0) {
            throw new PurchaseError(400, "Select at least one subject to purchase");
        }

        const effectiveGrade =
            !includesExams && [9, 10, 11, 12].includes(gradeLevel) ? 12 : gradeLevel;

        const subjects = await db.examSubject.findMany({
            where: { id: { in: cleanSubjectIds } },
            select: { id: true, name: true },
        });
        if (subjects.length !== cleanSubjectIds.length) {
            throw new PurchaseError(404, "One or more selected subjects were not found");
        }

        let totalAmount = 0;
        const examSubjectsToUnlock = [];
        const notesSubjectsToUnlock = [];

        for (const sub of subjects) {
            if (includesExams) {
                const examBundle = await computeSubjectExamBundle(
                    studentId,
                    sub.id,
                    effectiveGrade,
                    stream,
                    activeRules,
                    db
                );
                if (examBundle.hasUnpaidExams) {
                    if (!Number.isFinite(examBundle.price)) {
                        throw new PurchaseError(
                            409,
                            `Exam bundle pricing is not configured for ${sub.name} (Grade ${effectiveGrade})`
                        );
                    }
                    totalAmount += examBundle.price;
                    examSubjectsToUnlock.push(sub.id);
                }
            }

            if (includesShortNotes) {
                const isPaidNotes = isShortNotesPaidFromRules(
                    sub.id,
                    effectiveGrade,
                    activeRules
                );
                const unlockedNotes =
                    !isPaidNotes ||
                    (await studentHasShortNotesAccess(studentId, sub.id, effectiveGrade, db));
                if (!unlockedNotes) {
                    const rule = selectShortNotesPricingRule(sub.id, effectiveGrade, activeRules);
                    const gradeRule = selectGradePricingRule(effectiveGrade, activeRules);
                    const effectiveNotesPrice = Number.isFinite(rule?.shortNotesPrice)
                        ? rule.shortNotesPrice
                        : Number.isFinite(gradeRule?.shortNotesPrice)
                          ? gradeRule.shortNotesPrice
                          : null;
                    if (!Number.isFinite(effectiveNotesPrice)) {
                        throw new PurchaseError(
                            409,
                            `Short notes pricing is not configured for ${sub.name} (Grade ${effectiveGrade})`
                        );
                    }
                    totalAmount += effectiveNotesPrice;
                    notesSubjectsToUnlock.push(sub.id);
                }
            }
        }

        if (examSubjectsToUnlock.length === 0 && notesSubjectsToUnlock.length === 0) {
            throw new PurchaseError(
                409,
                "All selected subjects are already unlocked or free for your grade"
            );
        }

        const coveredSubjectIds = uniqueStrings([
            ...examSubjectsToUnlock,
            ...notesSubjectsToUnlock,
        ]);

        const pendingList = await db.studentExamPurchase.findMany({
            where: {
                studentId,
                status: "PENDING",
                scopeLevel: "SUBJECT",
                gradeLevel: effectiveGrade,
                includesExams: examSubjectsToUnlock.length > 0,
                includesShortNotes: notesSubjectsToUnlock.length > 0,
            },
            select: { id: true, subjectId: true, subjectIds: true },
        });
        const duplicate = pendingList.find((p) => {
            const pSubjects = p.subjectIds?.length
                ? p.subjectIds
                : p.subjectId
                  ? [p.subjectId]
                  : [];
            return sameStringSet(pSubjects, coveredSubjectIds);
        });
        if (duplicate) {
            throw new PurchaseError(409, "A matching subject purchase is already pending", {
                purchaseId: duplicate.id,
            });
        }

        const purchase = await db.studentExamPurchase.create({
            data: {
                studentId,
                scopeLevel: "SUBJECT",
                subjectId: coveredSubjectIds.length === 1 ? coveredSubjectIds[0] : null,
                subjectIds: coveredSubjectIds,
                gradeLevel: effectiveGrade,
                allSubjects: false,
                includesExams: examSubjectsToUnlock.length > 0,
                includesShortNotes: notesSubjectsToUnlock.length > 0,
                amount: totalAmount,
                ...paymentMeta,
            },
            include: purchaseInclude,
        });

        return { purchase };
    }

    // 4. YEAR bundle: pay once to unlock every exam across all subjects for one year
    if (normalizedScope === "YEAR") {
        const parsedYear = Number(rawYear);
        if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > 2100) {
            throw new PurchaseError(400, "A valid exam year is required for YEAR bundle purchase");
        }

        const yearExams = await db.nationalExam.findMany({
            where: {
                year: parsedYear,
                gradeLevel,
                ...(stream
                    ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] }
                    : {}),
            },
        });
        if (yearExams.length === 0) {
            throw new PurchaseError(
                404,
                `No exams found for year ${parsedYear} (Grade ${gradeLevel})`
            );
        }

        const gradeRule = selectGradePricingRule(gradeLevel, activeRules);
        const examAccessPairs = await Promise.all(
            yearExams.map(async (exam) => ({
                exam,
                access: await getExamAccessState(studentId, exam, db),
            }))
        );

        const unpaidExams = includesExams
            ? examAccessPairs.filter(
                  ({ access }) => access.accessType !== "FREE" && !access.fullAccess
              )
            : [];

        let examsAmount = 0;
        const needsExams = unpaidExams.length > 0;
        if (needsExams) {
            if (Number.isFinite(gradeRule?.yearExamsPrice)) {
                examsAmount = gradeRule.yearExamsPrice;
            } else if (unpaidExams.every(({ access }) => Number.isFinite(access.perExamPrice))) {
                examsAmount = unpaidExams.reduce((sum, { access }) => sum + access.perExamPrice, 0);
            } else {
                throw new PurchaseError(
                    409,
                    `Year bundle pricing is not configured for ${parsedYear} (Grade ${gradeLevel})`
                );
            }
        }

        const uniqueSubjectIds = uniqueStrings(yearExams.map((e) => e.subjectId));
        let notesAmount = 0;
        const notesSubjectsToUnlock = [];
        if (includesShortNotes) {
            for (const sid of uniqueSubjectIds) {
                const isPaidNotes = isShortNotesPaidFromRules(sid, gradeLevel, activeRules);
                const unlockedNotes =
                    !isPaidNotes ||
                    (await studentHasShortNotesAccess(studentId, sid, gradeLevel, db));
                if (!unlockedNotes) {
                    const rule = selectShortNotesPricingRule(sid, gradeLevel, activeRules);
                    if (!Number.isFinite(rule?.shortNotesPrice)) {
                        throw new PurchaseError(
                            409,
                            `Short notes pricing is not configured for all subjects in ${parsedYear}`
                        );
                    }
                    notesAmount += rule.shortNotesPrice;
                    notesSubjectsToUnlock.push(sid);
                }
            }
        }

        const needsNotes = notesSubjectsToUnlock.length > 0;
        if (!needsExams && !needsNotes) {
            throw new PurchaseError(
                409,
                `All exams for ${parsedYear} (Grade ${gradeLevel}) are already unlocked or free`
            );
        }

        const existingPending = await db.studentExamPurchase.findFirst({
            where: {
                studentId,
                status: "PENDING",
                scopeLevel: "YEAR",
                year: parsedYear,
                gradeLevel,
                includesExams: needsExams,
                includesShortNotes: needsNotes,
            },
            select: { id: true },
        });
        if (existingPending) {
            throw new PurchaseError(409, `A purchase for year ${parsedYear} is already pending`, {
                purchaseId: existingPending.id,
            });
        }

        const purchase = await db.studentExamPurchase.create({
            data: {
                studentId,
                scopeLevel: "YEAR",
                year: parsedYear,
                gradeLevel,
                examIds: unpaidExams.map(({ exam }) => exam.id),
                subjectIds: needsNotes ? notesSubjectsToUnlock : uniqueSubjectIds,
                allSubjects: false,
                includesExams: needsExams,
                includesShortNotes: needsNotes,
                amount: examsAmount + notesAmount,
                ...paymentMeta,
            },
            include: purchaseInclude,
        });

        return { purchase };
    }

    // 5. ALL_SUBJECTS bundle: pay once to unlock every subject's exams and/or short notes
    const effectiveGrade =
        !includesExams && [9, 10, 11, 12].includes(gradeLevel) ? 12 : gradeLevel;
    const curriculumGrades = effectiveGrade === 12 ? [9, 10, 11, 12] : [effectiveGrade];
    const gradeRule = selectGradePricingRule(effectiveGrade, activeRules);

    const subjects = await db.examSubject.findMany({
        where: {
            gradeLevels: includesExams ? { has: effectiveGrade } : { hasSome: curriculumGrades },
            ...(stream ? { OR: [{ stream: null }, { stream: "COMMON" }, { stream }] } : {}),
        },
        orderBy: [{ order: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
    });

    if (subjects.length === 0) {
        throw new PurchaseError(404, `No subjects found for Grade ${effectiveGrade}`);
    }

    let examsAmount = 0;
    let needsExams = false;
    if (includesExams) {
        const bundles = await Promise.all(
            subjects.map((sub) =>
                computeSubjectExamBundle(studentId, sub.id, effectiveGrade, stream, activeRules, db)
            )
        );
        const unpaidBundles = bundles.filter((b) => b.hasUnpaidExams);
        if (unpaidBundles.length > 0) {
            needsExams = true;
            if (Number.isFinite(gradeRule?.allSubjectsExamPrice)) {
                examsAmount = gradeRule.allSubjectsExamPrice;
            } else if (unpaidBundles.every((b) => Number.isFinite(b.price))) {
                examsAmount = unpaidBundles.reduce((sum, b) => sum + b.price, 0);
            } else {
                throw new PurchaseError(
                    409,
                    `All-subjects exam bundle pricing is not configured for Grade ${effectiveGrade}`
                );
            }
        }
    }

    let notesAmount = 0;
    let needsShortNotes = false;
    if (includesShortNotes) {
        const noteStates = await Promise.all(
            subjects.map(async (sub) => {
                const isPaidNotes = isShortNotesPaidFromRules(
                    sub.id,
                    effectiveGrade,
                    activeRules
                );
                const unlocked =
                    !isPaidNotes ||
                    (await studentHasShortNotesAccess(studentId, sub.id, effectiveGrade, db));
                const rule = selectShortNotesPricingRule(sub.id, effectiveGrade, activeRules);
                return {
                    subject: sub,
                    unlocked,
                    price: rule?.shortNotesPrice ?? null,
                };
            })
        );
        const lockedNotes = noteStates.filter((s) => !s.unlocked);
        if (lockedNotes.length > 0) {
            needsShortNotes = true;
            if (Number.isFinite(gradeRule?.allShortNotesPrice)) {
                notesAmount = gradeRule.allShortNotesPrice;
            } else if (lockedNotes.every((s) => Number.isFinite(s.price))) {
                notesAmount = lockedNotes.reduce((sum, s) => sum + s.price, 0);
            } else {
                throw new PurchaseError(
                    409,
                    `All-subjects short notes pricing is not configured for Grade ${effectiveGrade}`
                );
            }
        }
    }

    if (!needsExams && !needsShortNotes) {
        throw new PurchaseError(
            409,
            `All subjects for Grade ${effectiveGrade} are already unlocked or free`
        );
    }

    const existingPending = await db.studentExamPurchase.findFirst({
        where: {
            studentId,
            status: "PENDING",
            scopeLevel: "ALL_SUBJECTS",
            allSubjects: true,
            gradeLevel: effectiveGrade,
            includesExams: needsExams,
            includesShortNotes: needsShortNotes,
        },
        select: { id: true },
    });
    if (existingPending) {
        throw new PurchaseError(409, "A matching all-subjects purchase is already pending", {
            purchaseId: existingPending.id,
        });
    }

    const purchase = await db.studentExamPurchase.create({
        data: {
            studentId,
            scopeLevel: "ALL_SUBJECTS",
            gradeLevel: effectiveGrade,
            subjectIds: subjects.map((s) => s.id),
            allSubjects: true,
            includesExams: needsExams,
            includesShortNotes: needsShortNotes,
            amount: examsAmount + notesAmount,
            ...paymentMeta,
        },
        include: purchaseInclude,
    });

    return { purchase };
};
