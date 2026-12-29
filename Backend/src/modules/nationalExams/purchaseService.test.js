import assert from "node:assert/strict";
import test from "node:test";
import { createStudentPurchaseRequest, PurchaseError } from "./purchaseService.js";

const buildMockDb = ({
    profile = { gradeLevel: 12, stream: "NATURAL" },
    rules = [],
    subjects = [],
    exams = [],
    pendingPurchases = [],
    paidPurchase = null,
} = {}) => {
    const created = [];
    return {
        created,
        studentProfile: { findUnique: async () => profile },
        examPricingRule: { findMany: async () => rules },
        examSubject: {
            findMany: async ({ where } = {}) => {
                if (where?.id?.in) return subjects.filter((s) => where.id.in.includes(s.id));
                return subjects;
            },
        },
        nationalExam: {
            findUnique: async ({ where }) => exams.find((e) => e.id === where.id) || null,
            findMany: async ({ where } = {}) => {
                if (where?.id?.in) return exams.filter((e) => where.id.in.includes(e.id));
                return exams.filter(
                    (e) =>
                        (!where?.subjectId || e.subjectId === where.subjectId) &&
                        (!where?.gradeLevel || e.gradeLevel === where.gradeLevel) &&
                        (!where?.year || e.year === where.year)
                );
            },
        },
        studentExamAccess: { findFirst: async () => null },
        studentExamPurchase: {
            findFirst: async ({ where }) => {
                if (where.status === "PENDING") return null;
                return paidPurchase;
            },
            findMany: async () => pendingPurchases,
            create: async ({ data }) => {
                const row = { id: `purchase-${created.length + 1}`, status: "PENDING", ...data };
                created.push(row);
                return row;
            },
        },
    };
};

test("MULTI_EXAM computes total across exams and deduplicates subject short notes", async () => {
    const db = buildMockDb({
        exams: [
            { id: "e1", title: "Math 2024", subjectId: "sub-math", gradeLevel: 12, year: 2024, isPremium: true },
            { id: "e2", title: "Math 2025", subjectId: "sub-math", gradeLevel: 12, year: 2025, isPremium: true },
        ],
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 12,
                accessType: "FREE",
                perExamPrice: 40,
                shortNotesPrice: 100,
                updatedAt: new Date("2026-01-01"),
            },
            {
                scopeLevel: "SUBJECT",
                subjectId: "sub-math",
                gradeLevel: 12,
                accessType: "PAID",
                shortNotesAccess: "PAID",
                updatedAt: new Date("2026-01-02"),
            },
        ],
    });

    const { purchase } = await createStudentPurchaseRequest(
        {
            studentId: "stu-1",
            scope: "MULTI_EXAM",
            examIds: ["e1", "e2"],
            includesExams: true,
            includesShortNotes: true,
        },
        db
    );

    assert.equal(purchase.scopeLevel, "MULTI_EXAM");
    assert.deepEqual(purchase.examIds, ["e1", "e2"]);
    assert.deepEqual(purchase.subjectIds, ["sub-math"]);
    assert.equal(purchase.amount, 180); // 40 + 40 + single 100 short-notes charge for sub-math
});

test("SUBJECT bundle supports unlocking full subject exams + notes for multiple subjects", async () => {
    const db = buildMockDb({
        subjects: [
            { id: "sub-math", name: "Mathematics" },
            { id: "sub-phy", name: "Physics" },
        ],
        exams: [
            { id: "e1", title: "Math 2024", subjectId: "sub-math", gradeLevel: 12, year: 2024, isPremium: true },
            { id: "e2", title: "Physics 2024", subjectId: "sub-phy", gradeLevel: 12, year: 2024, isPremium: true },
        ],
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 12,
                accessType: "FREE",
                perExamPrice: 50,
                subjectExamsPrice: 120,
                shortNotesPrice: 80,
                updatedAt: new Date("2026-01-01"),
            },
            {
                scopeLevel: "SUBJECT",
                subjectId: "sub-math",
                gradeLevel: 12,
                accessType: "PAID",
                shortNotesAccess: "PAID",
                updatedAt: new Date("2026-01-02"),
            },
            {
                scopeLevel: "SUBJECT",
                subjectId: "sub-phy",
                gradeLevel: 12,
                accessType: "PAID",
                shortNotesAccess: "PAID",
                updatedAt: new Date("2026-01-02"),
            },
        ],
    });

    const { purchase } = await createStudentPurchaseRequest(
        {
            studentId: "stu-1",
            scope: "SUBJECT",
            subjectIds: ["sub-math", "sub-phy"],
            gradeLevel: 12,
            includesExams: true,
            includesShortNotes: true,
        },
        db
    );

    assert.equal(purchase.scopeLevel, "SUBJECT");
    assert.deepEqual(purchase.subjectIds, ["sub-math", "sub-phy"]);
    assert.equal(purchase.amount, 400); // (120 + 80) * 2 subjects
});

test("ALL_SUBJECTS uses grade allSubjectsExamPrice and allShortNotesPrice for one-time unlock", async () => {
    const db = buildMockDb({
        subjects: [
            { id: "sub-math", name: "Mathematics" },
            { id: "sub-phy", name: "Physics" },
            { id: "sub-chem", name: "Chemistry" },
        ],
        exams: [
            { id: "e1", title: "Math 2024", subjectId: "sub-math", gradeLevel: 12, year: 2024, isPremium: true },
        ],
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 12,
                accessType: "FREE",
                perExamPrice: 50,
                subjectExamsPrice: 150,
                allSubjectsExamPrice: 350,
                shortNotesPrice: 100,
                allShortNotesPrice: 220,
                updatedAt: new Date("2026-01-01"),
            },
            {
                scopeLevel: "SUBJECT",
                subjectId: "sub-math",
                gradeLevel: 12,
                accessType: "PAID",
                shortNotesAccess: "PAID",
                updatedAt: new Date("2026-01-02"),
            },
        ],
    });

    const examsOnly = await createStudentPurchaseRequest(
        {
            studentId: "stu-1",
            scope: "ALL_SUBJECTS",
            gradeLevel: 12,
            includesExams: true,
            includesShortNotes: false,
        },
        db
    );
    assert.equal(examsOnly.purchase.allSubjects, true);
    assert.equal(examsOnly.purchase.amount, 350);
    assert.equal(examsOnly.purchase.includesExams, true);
    assert.equal(examsOnly.purchase.includesShortNotes, false);

    const notesOnly = await createStudentPurchaseRequest(
        {
            studentId: "stu-1",
            scope: "ALL_SUBJECTS",
            gradeLevel: 12,
            includesExams: false,
            includesShortNotes: true,
        },
        db
    );
    assert.equal(notesOnly.purchase.allSubjects, true);
    assert.equal(notesOnly.purchase.amount, 220);
    assert.equal(notesOnly.purchase.includesExams, false);
    assert.equal(notesOnly.purchase.includesShortNotes, true);
});

test("rejects purchase when neither exams nor short notes are requested", async () => {
    await assert.rejects(
        () =>
            createStudentPurchaseRequest(
                {
                    studentId: "stu-1",
                    scope: "ALL_SUBJECTS",
                    includesExams: false,
                    includesShortNotes: false,
                },
                buildMockDb()
            ),
        (err) => err instanceof PurchaseError && err.status === 400
    );
});

test("YEAR bundle unlocks all subjects for a single exam year at yearExamsPrice", async () => {
    const db = buildMockDb({
        exams: [
            { id: "e1", title: "Math 2024", subjectId: "sub-math", gradeLevel: 12, year: 2024, isPremium: true },
            { id: "e2", title: "Physics 2024", subjectId: "sub-phy", gradeLevel: 12, year: 2024, isPremium: true },
        ],
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 12,
                accessType: "PAID",
                perExamPrice: 60,
                yearExamsPrice: 100,
                updatedAt: new Date("2026-01-01"),
            },
        ],
    });

    const { purchase } = await createStudentPurchaseRequest(
        {
            studentId: "stu-1",
            scope: "YEAR",
            year: 2024,
            gradeLevel: 12,
            includesExams: true,
            includesShortNotes: false,
        },
        db
    );

    assert.equal(purchase.scopeLevel, "YEAR");
    assert.equal(purchase.year, 2024);
    assert.equal(purchase.gradeLevel, 12);
    assert.equal(purchase.amount, 100);
});
