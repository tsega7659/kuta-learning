import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../prisma.js";
import { sendLicenseBatchEmail } from "../../services/emailService.js";
import {
    isShortNotesPaidFromRules,
    selectExamPricingRule,
} from "../nationalExams/accessService.js";

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const randomSegment = (length = 4) => {
    const bytes = crypto.randomBytes(length);
    let out = "";
    for (let i = 0; i < length; i++) {
        out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
    }
    return out;
};

const normalizeSubjectTag = (subject) => {
    const raw = (subject?.code || subject?.name || "ALL")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    return (raw.slice(0, 4) || "SUBJ").padEnd(4, "X").slice(0, 4);
};

const displayLicenseSubject = (subject) =>
    subject || { id: null, name: "All subjects", code: null };

const generateUniqueCodes = async (gradeLevel, subject, quantity) => {
    const tag = normalizeSubjectTag(subject);
    const prefix = `KUTA-G${gradeLevel}-${tag}`;
    const candidates = new Set();

    while (candidates.size < quantity) {
        candidates.add(`${prefix}-${randomSegment(4)}-${randomSegment(4)}`);
    }

    // Verify no collisions against existing DB keys
    const existing = await prisma.activationKey.findMany({
        where: { code: { in: Array.from(candidates) } },
        select: { code: true },
    });
    const existingSet = new Set(existing.map((k) => k.code));
    for (const code of existingSet) {
        candidates.delete(code);
    }

    while (candidates.size < quantity) {
        const nextCode = `${prefix}-${randomSegment(4)}-${randomSegment(4)}`;
        if (!existingSet.has(nextCode)) {
            const clash = await prisma.activationKey.findUnique({
                where: { code: nextCode },
                select: { id: true },
            });
            if (!clash) candidates.add(nextCode);
        }
    }

    return Array.from(candidates);
};

const csvEscape = (value) => {
    if (value === null || value === undefined) return "";
    const str = String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

const buildBatchCsv = (batch) => {
    const headers = [
        "Code",
        "Status",
        "School",
        "Grade",
        "Subject",
        "ShortNotes",
        "YearRange",
        "RedeemedBy",
        "RedeemedAt",
        "CreatedAt",
    ];
    const yearRange = `${batch.startYear}-${batch.endYear}`;
    const rows = batch.keys.map((key) => {
        const redeemedBy = key.redeemedByUser
            ? `${key.redeemedByUser.studentProfile?.name || ""} (${key.redeemedByUser.email})`.trim()
            : "";
        return [
            key.code,
            key.status,
            batch.school.name,
            `Grade ${batch.gradeLevel}`,
            batch.subject?.name || "All subjects",
            batch.includeShortNotes ? "Included" : "Not included",
            yearRange,
            redeemedBy,
            key.redeemedAt ? new Date(key.redeemedAt).toISOString() : "",
            new Date(key.createdAt).toISOString(),
        ]
            .map(csvEscape)
            .join(",");
    });
    return [headers.join(","), ...rows].join("\n");
};

// ── 1. GET /api/super-admin/analytics ─────────────────────────────────────────
export const getAnalyticsOverview = async (req, res) => {
    try {
        const targetGrades = [6, 8, 12];

        const [
            totalStudents,
            payingStudents,
            studentProfilesByGrade,
            exams,
            activePricingRules,
            totalSubjects,
            totalSchools,
            activeSchools,
            keyStatusCounts,
            recentBatches,
        ] = await Promise.all([
            prisma.user.count({ where: { role: "STUDENT" } }),
            prisma.studentExamPurchase.findMany({
                where: { status: "PAID" },
                distinct: ["studentId"],
                select: { studentId: true },
            }),
            prisma.studentProfile.groupBy({
                by: ["gradeLevel"],
                _count: { _all: true },
            }),
            prisma.nationalExam.findMany({
                select: {
                    id: true,
                    subjectId: true,
                    gradeLevel: true,
                    year: true,
                    isPremium: true,
                },
            }),
            prisma.examPricingRule.findMany({
                where: { isActive: true },
                select: {
                    scopeLevel: true,
                    gradeLevel: true,
                    subjectId: true,
                    examId: true,
                    accessType: true,
                    updatedAt: true,
                },
            }),
            prisma.examSubject.count(),
            prisma.school.count(),
            prisma.school.count({ where: { status: "ACTIVE" } }),
            prisma.activationKey.groupBy({
                by: ["status"],
                _count: { _all: true },
            }),
            prisma.schoolLicenseBatch.findMany({
                take: 5,
                orderBy: { createdAt: "desc" },
                include: {
                    school: { select: { id: true, name: true } },
                    subject: { select: { id: true, name: true, code: true } },
                    keys: { select: { status: true } },
                },
            }),
        ]);

        const gradeStudentMap = new Map(
            studentProfilesByGrade.map((g) => [g.gradeLevel, g._count._all])
        );

        const examsWithAccess = exams.map((exam) => ({
            ...exam,
            accessType:
                selectExamPricingRule(exam, activePricingRules)?.accessType ||
                (exam.isPremium ? "PAID" : "FREE"),
        }));
        const availableYears = Array.from(new Set(exams.map((e) => e.year))).sort((a, b) => b - a);
        const freeExams = examsWithAccess.filter((e) => e.accessType === "FREE").length;
        const paidExams = examsWithAccess.filter((e) => e.accessType === "PAID").length;
        const previewExams = examsWithAccess.filter((e) => e.accessType === "PREVIEW").length;

        const gradeBreakdown = targetGrades.map((grade) => {
            const gradeExams = examsWithAccess.filter((e) => e.gradeLevel === grade);
            const years = Array.from(new Set(gradeExams.map((e) => e.year))).sort((a, b) => b - a);
            return {
                gradeLevel: grade,
                students: gradeStudentMap.get(grade) || 0,
                totalExams: gradeExams.length,
                freeExams: gradeExams.filter((e) => e.accessType === "FREE").length,
                paidExams: gradeExams.filter((e) => e.accessType === "PAID").length,
                previewExams: gradeExams.filter((e) => e.accessType === "PREVIEW").length,
                yearsCovered: years.length,
                minYear: years.length ? years[years.length - 1] : null,
                maxYear: years.length ? years[0] : null,
            };
        });

        const keyCounts = { UNUSED: 0, REDEEMED: 0, REVOKED: 0 };
        for (const row of keyStatusCounts) {
            keyCounts[row.status] = row._count._all;
        }
        const totalKeysGenerated = keyCounts.UNUSED + keyCounts.REDEEMED + keyCounts.REVOKED;

        res.json({
            students: {
                total: totalStudents,
                paying: payingStudents.length,
                byGrade: {
                    grade6: gradeStudentMap.get(6) || 0,
                    grade8: gradeStudentMap.get(8) || 0,
                    grade12: gradeStudentMap.get(12) || 0,
                },
            },
            content: {
                totalExams: exams.length,
                totalSubjects,
                availableYears,
                yearsCount: availableYears.length,
                freeExams,
                paidExams,
                previewExams,
            },
            licensing: {
                totalSchools,
                activeSchools,
                totalKeysGenerated,
                redeemedKeys: keyCounts.REDEEMED,
                availableKeys: keyCounts.UNUSED,
                revokedKeys: keyCounts.REVOKED,
                redemptionRate:
                    totalKeysGenerated > 0
                        ? Math.round((keyCounts.REDEEMED / totalKeysGenerated) * 1000) / 10
                        : 0,
            },
            gradeBreakdown,
            recentBatches: recentBatches.map((b) => ({
                id: b.id,
                schoolName: b.school.name,
                subjectName: b.subject?.name || "All subjects",
                allSubjects: b.allSubjects,
                includeShortNotes: b.includeShortNotes,
                gradeLevel: b.gradeLevel,
                startYear: b.startYear,
                endYear: b.endYear,
                quantity: b.quantity,
                redeemed: b.keys.filter((k) => k.status === "REDEEMED").length,
                unused: b.keys.filter((k) => k.status === "UNUSED").length,
                createdAt: b.createdAt,
            })),
        });
    } catch (err) {
        console.error("Super admin analytics error:", err);
        res.status(500).json({ message: "Failed to load analytics overview" });
    }
};

// ── 2. GET /api/super-admin/pricing ───────────────────────────────────────────
export const getPricingRules = async (req, res) => {
    try {
        const [rules, subjects, exams] = await Promise.all([
            prisma.examPricingRule.findMany({
                orderBy: [{ scopeLevel: "asc" }, { gradeLevel: "asc" }, { updatedAt: "desc" }],
                include: {
                    subject: { select: { id: true, name: true, code: true } },
                    exam: { select: { id: true, title: true, year: true, gradeLevel: true } },
                },
            }),
            prisma.examSubject.findMany({
                orderBy: [{ order: "asc" }, { name: "asc" }],
                select: {
                    id: true,
                    name: true,
                    code: true,
                    gradeLevels: true,
                    stream: true,
                },
            }),
            prisma.nationalExam.findMany({
                orderBy: [{ gradeLevel: "asc" }, { year: "desc" }],
                select: {
                    id: true,
                    title: true,
                    year: true,
                    gradeLevel: true,
                    stream: true,
                    isPremium: true,
                    subjectId: true,
                    subject: { select: { id: true, name: true, code: true } },
                },
            }),
        ]);

        res.json({
            grades: [6, 8, 12],
            rules,
            subjects,
            exams,
        });
    } catch (err) {
        console.error("Get pricing rules error:", err);
        res.status(500).json({ message: "Failed to load pricing rules" });
    }
};

// ── 3. POST /api/super-admin/pricing ──────────────────────────────────────────
export const upsertPricingRule = async (req, res) => {
    try {
        const {
            scopeLevel,
            gradeLevel,
            subjectId,
            examId,
            accessType,
            shortNotesAccess,
            perExamPrice,
            subjectExamsPrice,
            yearExamsPrice,
            allSubjectsExamPrice,
            shortNotesPrice,
            allShortNotesPrice,
            isActive = true,
        } = req.body;

        if (!["GRADE", "SUBJECT", "EXAM"].includes(scopeLevel)) {
            return res.status(400).json({ message: "scopeLevel must be GRADE, SUBJECT, or EXAM" });
        }
        if (!["FREE", "PAID", "PREVIEW"].includes(accessType)) {
            return res.status(400).json({ message: "accessType must be FREE, PAID, or PREVIEW" });
        }

        const resolvedShortNotesAccess = shortNotesAccess
            ? String(shortNotesAccess).toUpperCase()
            : shortNotesPrice !== undefined && shortNotesPrice !== null && shortNotesPrice !== "" && Number(shortNotesPrice) > 0
              ? "PAID"
              : "FREE";
        if (!["FREE", "PAID"].includes(resolvedShortNotesAccess)) {
            return res.status(400).json({ message: "shortNotesAccess must be FREE or PAID" });
        }

        const parsedGrade =
            gradeLevel !== undefined && gradeLevel !== null && gradeLevel !== ""
                ? Number(gradeLevel)
                : null;

        if (parsedGrade !== null && !Number.isInteger(parsedGrade)) {
            return res.status(400).json({ message: "gradeLevel must be a valid integer" });
        }

        if (scopeLevel === "GRADE" && !parsedGrade) {
            return res.status(400).json({ message: "gradeLevel is required for GRADE scope" });
        }
        if (scopeLevel === "SUBJECT" && !subjectId) {
            return res.status(400).json({ message: "subjectId is required for SUBJECT scope" });
        }
        if (scopeLevel === "EXAM" && !examId) {
            return res.status(400).json({ message: "examId is required for EXAM scope" });
        }

        const parsePrice = (value, fieldName, isFreeScope) => {
            if (isFreeScope) return { value: 0 };
            if (value === undefined || value === null || value === "") {
                return { value: null };
            }
            const n = Number(value);
            if (!Number.isFinite(n) || n < 0) {
                return { error: `${fieldName} must be a non-negative number` };
            }
            return { value: n };
        };

        const examPrice = parsePrice(perExamPrice, "perExamPrice", accessType === "FREE");
        const subjectBundlePrice = parsePrice(
            subjectExamsPrice,
            "subjectExamsPrice",
            accessType === "FREE"
        );
        const yearBundlePrice = parsePrice(
            yearExamsPrice,
            "yearExamsPrice",
            accessType === "FREE"
        );
        const allSubjectsBundlePrice = parsePrice(
            allSubjectsExamPrice,
            "allSubjectsExamPrice",
            accessType === "FREE"
        );
        const notesPrice = parsePrice(
            shortNotesPrice,
            "shortNotesPrice",
            resolvedShortNotesAccess === "FREE"
        );
        const allNotesBundlePrice = parsePrice(
            allShortNotesPrice,
            "allShortNotesPrice",
            resolvedShortNotesAccess === "FREE"
        );
        for (const parsed of [
            examPrice,
            subjectBundlePrice,
            yearBundlePrice,
            allSubjectsBundlePrice,
            notesPrice,
            allNotesBundlePrice,
        ]) {
            if (parsed.error) return res.status(400).json({ message: parsed.error });
        }

        const payload = {
            scopeLevel,
            gradeLevel: parsedGrade,
            subjectId: subjectId || null,
            examId: examId || null,
            accessType,
            shortNotesAccess: resolvedShortNotesAccess,
            perExamPrice: examPrice.value,
            subjectExamsPrice: subjectBundlePrice.value,
            yearExamsPrice: yearBundlePrice.value,
            allSubjectsExamPrice: allSubjectsBundlePrice.value,
            shortNotesPrice: notesPrice.value,
            allShortNotesPrice: allNotesBundlePrice.value,
            isActive: Boolean(isActive),
        };

        const isPaid = accessType !== "FREE" && Boolean(isActive);
        const isShortNotesPaid = resolvedShortNotesAccess !== "FREE" && Boolean(isActive);

        const rule = await prisma.$transaction(async (tx) => {
            const existing = await tx.examPricingRule.findFirst({
                where: {
                    scopeLevel,
                    gradeLevel: parsedGrade,
                    subjectId: subjectId || null,
                    examId: examId || null,
                },
            });

            const savedRule = existing
                ? await tx.examPricingRule.update({
                      where: { id: existing.id },
                      data: payload,
                  })
                : await tx.examPricingRule.create({
                      data: payload,
                  });

            // Keep NationalExam.isPremium in sync WITHOUT clobbering more-specific overrides
            if (scopeLevel === "EXAM" && examId) {
                await tx.nationalExam.update({
                    where: { id: examId },
                    data: { isPremium: isPaid },
                });
            } else if (scopeLevel === "SUBJECT" && subjectId) {
                const syncGrades =
                    parsedGrade === 12 ? [9, 10, 11, 12] : parsedGrade ? [parsedGrade] : null;
                const examOverrides = await tx.examPricingRule.findMany({
                    where: { scopeLevel: "EXAM", isActive: true, examId: { not: null } },
                    select: { examId: true },
                });
                const overriddenExamIds = examOverrides.map((r) => r.examId).filter(Boolean);
                await tx.nationalExam.updateMany({
                    where: {
                        subjectId,
                        ...(parsedGrade ? { gradeLevel: parsedGrade } : {}),
                        ...(overriddenExamIds.length > 0
                            ? { id: { notIn: overriddenExamIds } }
                            : {}),
                    },
                    data: { isPremium: isPaid },
                });
                await tx.noteChapter.updateMany({
                    where: {
                        subjectId,
                        ...(syncGrades ? { gradeLevel: { in: syncGrades } } : {}),
                    },
                    data: { isPremium: isShortNotesPaid },
                });
                await tx.shortNote.updateMany({
                    where: {
                        chapter: {
                            subjectId,
                            ...(syncGrades ? { gradeLevel: { in: syncGrades } } : {}),
                        },
                    },
                    data: { isPremium: isShortNotesPaid },
                });
            } else if (scopeLevel === "GRADE" && parsedGrade) {
                const syncGrades = parsedGrade === 12 ? [9, 10, 11, 12] : [parsedGrade];
                const [examOverrides, subjectOverrides] = await Promise.all([
                    tx.examPricingRule.findMany({
                        where: { scopeLevel: "EXAM", isActive: true, examId: { not: null } },
                        select: { examId: true },
                    }),
                    tx.examPricingRule.findMany({
                        where: {
                            scopeLevel: "SUBJECT",
                            isActive: true,
                            subjectId: { not: null },
                            OR: [{ gradeLevel: parsedGrade }, { gradeLevel: null }],
                        },
                        select: { subjectId: true },
                    }),
                ]);
                const overriddenExamIds = examOverrides.map((r) => r.examId).filter(Boolean);
                const overriddenSubjectIds = subjectOverrides.map((r) => r.subjectId).filter(Boolean);
                await tx.nationalExam.updateMany({
                    where: {
                        gradeLevel: parsedGrade,
                        ...(overriddenExamIds.length > 0
                            ? { id: { notIn: overriddenExamIds } }
                            : {}),
                        ...(overriddenSubjectIds.length > 0
                            ? { subjectId: { notIn: overriddenSubjectIds } }
                            : {}),
                    },
                    data: { isPremium: isPaid },
                });
                await tx.noteChapter.updateMany({
                    where: {
                        gradeLevel: { in: syncGrades },
                        ...(overriddenSubjectIds.length > 0
                            ? { subjectId: { notIn: overriddenSubjectIds } }
                            : {}),
                    },
                    data: { isPremium: isShortNotesPaid },
                });
                await tx.shortNote.updateMany({
                    where: {
                        chapter: {
                            gradeLevel: { in: syncGrades },
                            ...(overriddenSubjectIds.length > 0
                                ? { subjectId: { notIn: overriddenSubjectIds } }
                                : {}),
                        },
                    },
                    data: { isPremium: isShortNotesPaid },
                });
            }

            return savedRule;
        });

        res.json({ message: "Pricing rule saved", rule });
    } catch (err) {
        console.error("Upsert pricing rule error:", err);
        res.status(500).json({ message: "Failed to save pricing rule" });
    }
};

export const deletePricingRule = async (req, res) => {
    try {
        const { ruleId } = req.params;
        const rule = await prisma.examPricingRule.findUnique({ where: { id: ruleId } });
        if (!rule) return res.status(404).json({ message: "Pricing rule not found" });

        await prisma.examPricingRule.delete({ where: { id: ruleId } });
        res.json({ message: "Override removed; item now inherits its parent rule." });
    } catch (err) {
        console.error("Delete pricing rule error:", err);
        res.status(500).json({ message: "Failed to remove pricing rule" });
    }
};

export const getExamPurchases = async (req, res) => {
    try {
        const status = req.query.status ? String(req.query.status).toUpperCase() : null;
        const where = status && ["PENDING", "PAID", "CANCELLED"].includes(status)
            ? { status }
            : {};

        const [purchases, subjects, exams] = await Promise.all([
            prisma.studentExamPurchase.findMany({
                where,
                orderBy: [{ status: "asc" }, { createdAt: "desc" }],
                take: 150,
                include: {
                    student: {
                        select: {
                            id: true,
                            email: true,
                            studentProfile: { select: { name: true, gradeLevel: true, stream: true } },
                        },
                    },
                    exam: { select: { id: true, title: true, year: true, gradeLevel: true } },
                    subject: { select: { id: true, name: true, code: true } },
                },
            }),
            prisma.examSubject.findMany({ select: { id: true, name: true } }),
            prisma.nationalExam.findMany({ select: { id: true, title: true, year: true } }),
        ]);

        const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
        const examMap = new Map(exams.map((e) => [e.id, `${e.title} (${e.year})`]));

        res.json({
            purchases: purchases.map((p) => {
                const subNames = (p.subjectIds || [])
                    .map((id) => subjectMap.get(id))
                    .filter(Boolean);
                const examTitles = (p.examIds || [])
                    .map((id) => examMap.get(id))
                    .filter(Boolean);

                return {
                    ...p,
                    subjectNames: subNames.length
                        ? subNames
                        : p.subject?.name
                          ? [p.subject.name]
                          : [],
                    examTitles: examTitles.length
                        ? examTitles
                        : p.exam
                          ? [`${p.exam.title} (${p.exam.year})`]
                          : [],
                };
            }),
        });
    } catch (err) {
        console.error("Get exam purchases error:", err);
        res.status(500).json({ message: "Failed to load exam purchases" });
    }
};

export const confirmExamPurchase = async (req, res) => {
    try {
        const { purchaseId } = req.params;
        const purchase = await prisma.studentExamPurchase.findUnique({
            where: { id: purchaseId },
            include: {
                exam: { select: { id: true, title: true } },
                subject: { select: { id: true, name: true } },
            },
        });
        if (!purchase) return res.status(404).json({ message: "Exam purchase not found" });
        if (purchase.status === "CANCELLED") {
            return res.status(409).json({ message: "Cancelled purchases cannot be confirmed" });
        }
        if (purchase.status === "PAID") {
            return res.json({ message: "Purchase is already confirmed", purchase });
        }

        const updated = await prisma.studentExamPurchase.update({
            where: { id: purchaseId },
            data: {
                status: "PAID",
                paidAt: new Date(),
                rejectionReason: null,
                reviewedById: req.user?.id || null,
                reviewedAt: new Date(),
            },
        });
        res.json({
            message: "Payment confirmed and access granted",
            purchase: updated,
        });
    } catch (err) {
        console.error("Confirm exam purchase error:", err);
        res.status(500).json({ message: "Failed to confirm exam purchase" });
    }
};

export const cancelExamPurchase = async (req, res) => {
    try {
        const { purchaseId } = req.params;
        const purchase = await prisma.studentExamPurchase.findUnique({
            where: { id: purchaseId },
        });
        if (!purchase) return res.status(404).json({ message: "Purchase not found" });
        if (purchase.status === "PAID") {
            return res.status(409).json({ message: "Paid purchases cannot be cancelled here" });
        }
        if (purchase.status === "CANCELLED") {
            return res.json({ message: "Purchase is already cancelled", purchase });
        }

        const rejectionReason =
            typeof req.body?.reason === "string" && req.body.reason.trim()
                ? req.body.reason.trim().slice(0, 500)
                : null;

        const updated = await prisma.studentExamPurchase.update({
            where: { id: purchaseId },
            data: {
                status: "CANCELLED",
                rejectionReason,
                reviewedById: req.user?.id || null,
                reviewedAt: new Date(),
            },
        });
        res.json({ message: "Purchase request cancelled", purchase: updated });
    } catch (err) {
        console.error("Cancel exam purchase error:", err);
        res.status(500).json({ message: "Failed to cancel purchase" });
    }
};

// ── 4. GET /api/super-admin/schools ───────────────────────────────────────────
export const getSchools = async (req, res) => {
    try {
        const schools = await prisma.school.findMany({
            orderBy: { createdAt: "desc" },
            include: {
                licenseBatches: {
                    include: {
                        keys: { select: { status: true } },
                    },
                },
            },
        });

        const formatted = schools.map((school) => {
            let totalSeats = 0;
            let redeemed = 0;
            let unused = 0;
            let revoked = 0;

            for (const batch of school.licenseBatches) {
                totalSeats += batch.quantity;
                for (const key of batch.keys) {
                    if (key.status === "REDEEMED") redeemed++;
                    else if (key.status === "UNUSED") unused++;
                    else if (key.status === "REVOKED") revoked++;
                }
            }

            return {
                id: school.id,
                name: school.name,
                institutionType: school.institutionType,
                contactPerson: school.contactPerson,
                email: school.email,
                phone: school.phone,
                cityRegion: school.cityRegion,
                status: school.status,
                createdAt: school.createdAt,
                totalBatches: school.licenseBatches.length,
                totalSeatsPurchased: totalSeats,
                redeemedKeys: redeemed,
                availableKeys: unused,
                revokedKeys: revoked,
                redemptionRate:
                    totalSeats > 0 ? Math.round((redeemed / totalSeats) * 1000) / 10 : 0,
            };
        });

        res.json({ schools: formatted });
    } catch (err) {
        console.error("Get schools error:", err);
        res.status(500).json({ message: "Failed to load schools" });
    }
};

// ── 5. POST /api/super-admin/schools ──────────────────────────────────────────
export const createSchool = async (req, res) => {
    try {
        const {
            name,
            institutionType = "SCHOOL",
            contactPerson,
            email,
            phone,
            cityRegion,
            status = "ACTIVE",
        } = req.body;

        if (!name || !contactPerson || !email) {
            return res
                .status(400)
                .json({ message: "Name, contact person, and email are required" });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const existing = await prisma.school.findUnique({
            where: { email: normalizedEmail },
        });
        if (existing) {
            return res.status(409).json({ message: "A school with this email already exists" });
        }

        const school = await prisma.school.create({
            data: {
                name: name.trim(),
                institutionType,
                contactPerson: contactPerson.trim(),
                email: normalizedEmail,
                phone: phone ? phone.trim() : null,
                cityRegion: cityRegion ? cityRegion.trim() : null,
                status,
            },
        });

        res.status(201).json({ message: "Partner school registered", school });
    } catch (err) {
        console.error("Create school error:", err);
        res.status(500).json({ message: "Failed to register school" });
    }
};

// ── 6. PATCH /api/super-admin/schools/:id ─────────────────────────────────────
export const updateSchool = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, institutionType, contactPerson, phone, cityRegion, status } = req.body;

        const school = await prisma.school.update({
            where: { id },
            data: {
                ...(name !== undefined && { name: name.trim() }),
                ...(institutionType !== undefined && { institutionType }),
                ...(contactPerson !== undefined && { contactPerson: contactPerson.trim() }),
                ...(phone !== undefined && { phone: phone ? phone.trim() : null }),
                ...(cityRegion !== undefined && { cityRegion: cityRegion ? cityRegion.trim() : null }),
                ...(status !== undefined && { status }),
            },
        });

        res.json({ message: "School updated", school });
    } catch (err) {
        if (err.code === "P2025") {
            return res.status(404).json({ message: "School not found" });
        }
        console.error("Update school error:", err);
        res.status(500).json({ message: "Failed to update school" });
    }
};

// ── 7. GET /api/super-admin/licenses ──────────────────────────────────────────
export const getLicenseBatches = async (req, res) => {
    try {
        const { schoolId } = req.query;
        const batches = await prisma.schoolLicenseBatch.findMany({
            where: schoolId ? { schoolId } : undefined,
            orderBy: { createdAt: "desc" },
            include: {
                school: { select: { id: true, name: true, email: true, status: true } },
                subject: { select: { id: true, name: true, code: true } },
                keys: { select: { status: true } },
            },
        });

        const formatted = batches.map((b) => ({
            id: b.id,
            school: b.school,
            subject: displayLicenseSubject(b.subject),
            allSubjects: b.allSubjects,
            includeShortNotes: b.includeShortNotes,
            gradeLevel: b.gradeLevel,
            startYear: b.startYear,
            endYear: b.endYear,
            quantity: b.quantity,
            negotiatedPrice: b.negotiatedPrice,
            notes: b.notes,
            createdAt: b.createdAt,
            stats: {
                unused: b.keys.filter((k) => k.status === "UNUSED").length,
                redeemed: b.keys.filter((k) => k.status === "REDEEMED").length,
                revoked: b.keys.filter((k) => k.status === "REVOKED").length,
            },
        }));

        res.json({ batches: formatted });
    } catch (err) {
        console.error("Get license batches error:", err);
        res.status(500).json({ message: "Failed to load license batches" });
    }
};

// ── 8. GET /api/super-admin/licenses/:batchId ─────────────────────────────────
export const getLicenseBatchDetails = async (req, res) => {
    try {
        const { batchId } = req.params;
        const batch = await prisma.schoolLicenseBatch.findUnique({
            where: { id: batchId },
            include: {
                school: true,
                subject: { select: { id: true, name: true, code: true } },
                keys: {
                    orderBy: { createdAt: "asc" },
                    include: {
                        redeemedByUser: {
                            select: {
                                id: true,
                                email: true,
                                studentProfile: { select: { name: true, gradeLevel: true } },
                            },
                        },
                    },
                },
            },
        });

        if (!batch) {
            return res.status(404).json({ message: "License batch not found" });
        }

        res.json({
            batch: {
                ...batch,
                subject: displayLicenseSubject(batch.subject),
            },
        });
    } catch (err) {
        console.error("Get batch details error:", err);
        res.status(500).json({ message: "Failed to load batch details" });
    }
};

// ── 9. POST /api/super-admin/licenses/generate ────────────────────────────────
export const generateLicenseBatch = async (req, res) => {
    try {
        const {
            schoolId,
            gradeLevel,
            subjectId,
            allSubjects = false,
            includeShortNotes = false,
            startYear,
            endYear,
            quantity,
            negotiatedPrice,
            notes,
        } = req.body;

        const parsedGrade = Number(gradeLevel);
        const parsedStart = Number(startYear);
        const parsedEnd = Number(endYear);
        const parsedQty = Number(quantity);
        const parsedNegotiatedPrice =
            negotiatedPrice !== undefined && negotiatedPrice !== null && negotiatedPrice !== ""
                ? Number(negotiatedPrice)
                : null;

        if (typeof allSubjects !== "boolean" || typeof includeShortNotes !== "boolean") {
            return res.status(400).json({ message: "allSubjects and includeShortNotes must be booleans" });
        }
        const coversAllSubjects = allSubjects;
        if (
            !schoolId ||
            (!subjectId && !coversAllSubjects) ||
            !parsedGrade ||
            !parsedStart ||
            !parsedEnd ||
            !parsedQty
        ) {
            return res.status(400).json({
                message: "schoolId, gradeLevel, startYear, endYear, quantity, and either subjectId or allSubjects are required",
            });
        }
        if (
            !Number.isInteger(parsedGrade) ||
            !Number.isInteger(parsedStart) ||
            !Number.isInteger(parsedEnd) ||
            !Number.isInteger(parsedQty)
        ) {
            return res.status(400).json({
                message: "gradeLevel, startYear, endYear, and quantity must be whole numbers",
            });
        }
        if (
            parsedNegotiatedPrice !== null &&
            (!Number.isFinite(parsedNegotiatedPrice) || parsedNegotiatedPrice < 0)
        ) {
            return res.status(400).json({ message: "negotiatedPrice must be a non-negative number" });
        }
        if (parsedQty < 1 || parsedQty > 5000) {
            return res.status(400).json({ message: "quantity must be between 1 and 5000" });
        }
        if (parsedStart > parsedEnd) {
            return res.status(400).json({ message: "startYear cannot be greater than endYear" });
        }

        const [school, subject] = await Promise.all([
            prisma.school.findUnique({ where: { id: schoolId } }),
            subjectId && !coversAllSubjects
                ? prisma.examSubject.findUnique({ where: { id: subjectId } })
                : null,
        ]);

        if (!school) return res.status(404).json({ message: "School not found" });
        if (!coversAllSubjects && subjectId && !subject) return res.status(404).json({ message: "Subject not found" });
        if (!coversAllSubjects && !subject) {
            return res.status(400).json({ message: "Choose a subject or select allSubjects" });
        }

        // Enforce: activation codes may only target PAID/PREVIEW exams or PAID short notes
        const activeRules = await prisma.examPricingRule.findMany({
            where: { isActive: true },
            orderBy: { updatedAt: "desc" },
        });
        const candidateExams = await prisma.nationalExam.findMany({
            where: {
                gradeLevel: parsedGrade,
                year: { gte: parsedStart, lte: parsedEnd },
                ...(coversAllSubjects ? {} : { subjectId }),
            },
            select: {
                id: true,
                subjectId: true,
                gradeLevel: true,
                year: true,
                isPremium: true,
            },
        });
        const hasEligibleExam = candidateExams.some((exam) => {
            const rule = selectExamPricingRule(exam, activeRules);
            const accessType = rule?.accessType || (exam.isPremium ? "PAID" : "FREE");
            return accessType === "PAID" || accessType === "PREVIEW";
        });
        let hasEligibleShortNotes = false;
        if (includeShortNotes) {
            if (coversAllSubjects) {
                const gradeSubjects = await prisma.examSubject.findMany({
                    where: { gradeLevels: { has: parsedGrade } },
                    select: { id: true },
                });
                hasEligibleShortNotes = gradeSubjects.some((s) =>
                    isShortNotesPaidFromRules(s.id, parsedGrade, activeRules)
                );
            } else {
                hasEligibleShortNotes = isShortNotesPaidFromRules(
                    subjectId,
                    parsedGrade,
                    activeRules
                );
            }
        }
        if (!hasEligibleExam && !hasEligibleShortNotes) {
            return res.status(400).json({
                message:
                    "Activation codes can only be generated for PAID or PREVIEW exams or PAID short notes. All items in the selected scope are currently FREE.",
            });
        }

        const codes = await generateUniqueCodes(parsedGrade, subject, parsedQty);

        const batch = await prisma.$transaction(async (tx) => {
            const createdBatch = await tx.schoolLicenseBatch.create({
                data: {
                    schoolId,
                    gradeLevel: parsedGrade,
                    subjectId: coversAllSubjects ? null : subjectId,
                    allSubjects: coversAllSubjects,
                    includeShortNotes,
                    startYear: parsedStart,
                    endYear: parsedEnd,
                    quantity: parsedQty,
                    negotiatedPrice: parsedNegotiatedPrice,
                    notes: notes || null,
                    createdById: req.user?.id || null,
                },
            });

            await tx.activationKey.createMany({
                data: codes.map((code) => ({
                    batchId: createdBatch.id,
                    code,
                    status: "UNUSED",
                })),
            });

            return tx.schoolLicenseBatch.findUnique({
                where: { id: createdBatch.id },
                include: {
                    school: { select: { id: true, name: true, email: true } },
                    subject: { select: { id: true, name: true, code: true } },
                    keys: { orderBy: { createdAt: "asc" } },
                },
            });
        });

        res.status(201).json({
            message: `Generated ${parsedQty} activation keys for ${school.name}`,
            batch,
        });
    } catch (err) {
        console.error("Generate license batch error:", err);
        res.status(500).json({ message: "Failed to generate activation keys" });
    }
};

// ── 10. PATCH /api/super-admin/licenses/keys/:keyId/revoke ────────────────────
export const revokeActivationKey = async (req, res) => {
    try {
        const { keyId } = req.params;
        const key = await prisma.activationKey.findUnique({ where: { id: keyId } });
        if (!key) return res.status(404).json({ message: "Activation key not found" });

        if (key.status === "REVOKED") {
            return res.status(400).json({ message: "Activation key is already revoked" });
        }

        const updated = await prisma.$transaction(async (tx) => {
            await tx.studentExamAccess.deleteMany({
                where: { activationKeyId: keyId },
            });
            return tx.activationKey.update({
                where: { id: keyId },
                data: { status: "REVOKED" },
            });
        });

        res.json({ message: "Activation key deactivated", key: updated });
    } catch (err) {
        console.error("Revoke key error:", err);
        res.status(500).json({ message: "Failed to revoke key" });
    }
};

// ── 10b. GET /api/super-admin/licenses/keys ───────────────────────────────────
export const searchActivationKeys = async (req, res) => {
    try {
        const { search = "", status = "ALL", schoolId } = req.query;
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
        const q = String(search).trim();

        const where = {
            ...(status && status !== "ALL" ? { status } : {}),
            ...(schoolId ? { batch: { schoolId } } : {}),
            ...(q
                ? {
                      OR: [
                          { code: { contains: q, mode: "insensitive" } },
                          { redeemedByUser: { email: { contains: q, mode: "insensitive" } } },
                          {
                              redeemedByUser: {
                                  studentProfile: {
                                      name: { contains: q, mode: "insensitive" },
                                  },
                              },
                          },
                      ],
                  }
                : {}),
        };

        const [total, keys] = await Promise.all([
            prisma.activationKey.count({ where }),
            prisma.activationKey.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * limit,
                take: limit,
                include: {
                    batch: {
                        include: {
                            school: { select: { id: true, name: true } },
                            subject: { select: { id: true, name: true, code: true } },
                        },
                    },
                    redeemedByUser: {
                        select: {
                            id: true,
                            email: true,
                            studentProfile: { select: { name: true, gradeLevel: true } },
                        },
                    },
                },
            }),
        ]);

        res.json({
            keys,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    } catch (err) {
        console.error("Search activation keys error:", err);
        res.status(500).json({ message: "Failed to search activation keys" });
    }
};

// ── 10c. POST /api/super-admin/licenses/keys/:keyId/replace ───────────────────
export const replaceActivationKey = async (req, res) => {
    try {
        const { keyId } = req.params;
        const existing = await prisma.activationKey.findUnique({
            where: { id: keyId },
            include: {
                batch: {
                    include: {
                        school: { select: { id: true, name: true } },
                        subject: { select: { id: true, name: true, code: true } },
                    },
                },
            },
        });

        if (!existing) {
            return res.status(404).json({ message: "Activation key not found" });
        }
        if (existing.status === "REVOKED") {
            return res
                .status(400)
                .json({ message: "Cannot replace a key that is already revoked" });
        }

        const [newCode] = await generateUniqueCodes(
            existing.batch.gradeLevel,
            existing.batch.subject,
            1
        );

        const { revokedKey, replacementKey } = await prisma.$transaction(async (tx) => {
            await tx.studentExamAccess.deleteMany({
                where: { activationKeyId: existing.id },
            });

            const revoked = await tx.activationKey.update({
                where: { id: existing.id },
                data: { status: "REVOKED" },
            });

            const created = await tx.activationKey.create({
                data: {
                    batchId: existing.batchId,
                    code: newCode,
                    status: "UNUSED",
                    isRegenerated: true,
                },
                include: {
                    batch: {
                        include: {
                            school: { select: { id: true, name: true } },
                            subject: { select: { id: true, name: true, code: true } },
                        },
                    },
                },
            });

            return { revokedKey: revoked, replacementKey: created };
        });

        res.status(201).json({
            message: `Deactivated ${revokedKey.code} and generated replacement ${replacementKey.code}`,
            revokedKey,
            replacementKey,
        });
    } catch (err) {
        console.error("Replace activation key error:", err);
        res.status(500).json({ message: "Failed to replace activation key" });
    }
};

// ── 11. GET /api/super-admin/licenses/:batchId/export-csv ─────────────────────
export const exportBatchCsv = async (req, res) => {
    try {
        const { batchId } = req.params;
        const batch = await prisma.schoolLicenseBatch.findUnique({
            where: { id: batchId },
            include: {
                school: true,
                subject: true,
                keys: {
                    orderBy: { createdAt: "asc" },
                    include: {
                        redeemedByUser: {
                            select: {
                                email: true,
                                studentProfile: { select: { name: true } },
                            },
                        },
                    },
                },
            },
        });

        if (!batch) return res.status(404).json({ message: "License batch not found" });

        const csvContent = buildBatchCsv(batch);
        const safeSchool = batch.school.name.replace(/[^a-zA-Z0-9_-]/g, "_");
        const subjectName = batch.subject?.name || "all-subjects";
        const safeSubject = subjectName.replace(/[^a-zA-Z0-9_-]/g, "_");
        const filename = `kuta-keys-${safeSchool}-G${batch.gradeLevel}-${safeSubject}.csv`;

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(csvContent);
    } catch (err) {
        console.error("Export CSV error:", err);
        res.status(500).json({ message: "Failed to export CSV" });
    }
};

// ── 12. POST /api/super-admin/licenses/:batchId/email-csv ─────────────────────
export const emailBatchCsv = async (req, res) => {
    try {
        const { batchId } = req.params;
        const batch = await prisma.schoolLicenseBatch.findUnique({
            where: { id: batchId },
            include: {
                school: true,
                subject: true,
                keys: {
                    orderBy: { createdAt: "asc" },
                    include: {
                        redeemedByUser: {
                            select: {
                                email: true,
                                studentProfile: { select: { name: true } },
                            },
                        },
                    },
                },
            },
        });

        if (!batch) return res.status(404).json({ message: "License batch not found" });

        const csvContent = buildBatchCsv(batch);
        const safeSchool = batch.school.name.replace(/[^a-zA-Z0-9_-]/g, "_");
        const subjectName = batch.subject?.name || "All subjects";
        const safeSubject = subjectName.replace(/[^a-zA-Z0-9_-]/g, "_");
        const filename = `kuta-keys-${safeSchool}-G${batch.gradeLevel}-${safeSubject}.csv`;

        const result = await sendLicenseBatchEmail({
            to: batch.school.email,
            schoolName: batch.school.name,
            contactPerson: batch.school.contactPerson,
            gradeLevel: batch.gradeLevel,
            subjectName,
            startYear: batch.startYear,
            endYear: batch.endYear,
            quantity: batch.quantity,
            csvContent,
            filename,
        });

        res.json({
            message: result.devMode
                ? `Dev mode: CSV logged to server console for ${batch.school.email}`
                : `Activation keys CSV emailed to ${batch.school.email}`,
            devMode: Boolean(result.devMode),
        });
    } catch (err) {
        console.error("Email CSV error:", err);
        res.status(500).json({ message: err.message || "Failed to email CSV to school" });
    }
};

// ── 13. POST /api/super-admin/change-password ─────────────────────────────────
export const changeSuperAdminPassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (!currentPassword || !newPassword || String(newPassword).length < 6) {
            return res.status(400).json({
                message: "Current password and a new password (min 6 chars) are required",
            });
        }

        const user = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user || !user.passwordHash) {
            return res.status(404).json({ message: "User account not found" });
        }

        const valid = await bcrypt.compare(currentPassword, user.passwordHash);
        if (!valid) {
            return res.status(401).json({ message: "Current password is incorrect" });
        }

        const passwordHash = await bcrypt.hash(newPassword, 10);
        await prisma.user.update({
            where: { id: user.id },
            data: { passwordHash },
        });

        res.json({ message: "Password updated successfully" });
    } catch (err) {
        console.error("Change super admin password error:", err);
        res.status(500).json({ message: "Failed to update password" });
    }
};

// ── 14. DATA ENCODER (CONTENT_MANAGER) MANAGEMENT ─────────────────────────────
export const getDataEncoders = async (req, res) => {
    try {
        const encoders = await prisma.user.findMany({
            where: { role: "CONTENT_MANAGER" },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                email: true,
                role: true,
                createdAt: true,
                updatedAt: true,
            },
        });
        res.json({ encoders });
    } catch (err) {
        console.error("Get data encoders error:", err);
        res.status(500).json({ message: "Failed to load data encoders" });
    }
};

export const registerDataEncoder = async (req, res) => {
    try {
        const rawEmail = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const password = typeof req.body.password === "string" ? req.body.password : "";

        if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
            return res.status(400).json({ message: "A valid email address is required" });
        }
        if (password.length < 8) {
            return res.status(400).json({ message: "Password must be at least 8 characters" });
        }

        const existing = await prisma.user.findUnique({ where: { email: rawEmail } });
        if (existing) {
            return res.status(409).json({ message: `An account with email "${rawEmail}" already exists` });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const encoder = await prisma.user.create({
            data: {
                email: rawEmail,
                passwordHash,
                role: "CONTENT_MANAGER",
            },
            select: {
                id: true,
                email: true,
                role: true,
                createdAt: true,
                updatedAt: true,
            },
        });

        res.status(201).json({
            message: `Data encoder account created for ${encoder.email}`,
            encoder,
        });
    } catch (err) {
        console.error("Register data encoder error:", err);
        res.status(500).json({ message: "Failed to register data encoder" });
    }
};

export const resetEncoderPassword = async (req, res) => {
    try {
        const { id } = req.params;
        const newPassword = typeof req.body.newPassword === "string" ? req.body.newPassword : "";
        if (newPassword.length < 8) {
            return res.status(400).json({ message: "New password must be at least 8 characters" });
        }

        const target = await prisma.user.findUnique({ where: { id } });
        if (!target || target.role !== "CONTENT_MANAGER") {
            return res.status(404).json({ message: "Data encoder account not found" });
        }

        const passwordHash = await bcrypt.hash(newPassword, 10);
        await prisma.user.update({
            where: { id },
            data: { passwordHash },
        });

        res.json({ message: `Password reset for ${target.email}` });
    } catch (err) {
        console.error("Reset encoder password error:", err);
        res.status(500).json({ message: "Failed to reset encoder password" });
    }
};

export const deleteDataEncoder = async (req, res) => {
    try {
        const { id } = req.params;
        if (id === req.user.id) {
            return res.status(400).json({ message: "Cannot delete your own account" });
        }

        const target = await prisma.user.findUnique({ where: { id } });
        if (!target || target.role !== "CONTENT_MANAGER") {
            return res.status(404).json({ message: "Data encoder account not found" });
        }

        await prisma.user.delete({ where: { id } });
        res.json({ message: `Removed data encoder account ${target.email}` });
    } catch (err) {
        console.error("Delete data encoder error:", err);
        res.status(500).json({ message: "Failed to delete data encoder" });
    }
};
