import assert from "node:assert/strict";
import test from "node:test";
import {
    getExamAccessState,
    isShortNotesPaidFromRules,
    studentHasShortNotesAccess,
} from "./accessService.js";

const exam = {
    id: "exam-1",
    subjectId: "subject-1",
    gradeLevel: 8,
    year: 2025,
    isPremium: false,
};

const mockDb = ({ rules = [], purchase = null, schoolAccess = null } = {}) => ({
    examPricingRule: { findMany: async () => rules },
    studentExamPurchase: {
        findFirst: async (args) =>
            typeof purchase === "function" ? purchase(args) : purchase,
    },
    studentExamAccess: {
        findFirst: async (args) =>
            typeof schoolAccess === "function" ? schoolAccess(args) : schoolAccess,
    },
});

test("exam-specific pricing overrides broader pricing rules", async () => {
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [
            { scopeLevel: "GRADE", accessType: "FREE", updatedAt: new Date("2026-01-02") },
            {
                scopeLevel: "EXAM",
                examId: exam.id,
                accessType: "PREVIEW",
                perExamPrice: 75,
                updatedAt: new Date("2026-01-01"),
            },
        ],
    }));

    assert.equal(state.accessType, "PREVIEW");
    assert.equal(state.questionLimit, 5);
    assert.equal(state.fullAccess, false);
});

test("preview access unlocks the full exam after a confirmed purchase", async () => {
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [{
            scopeLevel: "EXAM",
            examId: exam.id,
            accessType: "PREVIEW",
            perExamPrice: 75,
        }],
        purchase: { includesShortNotes: true },
    }));

    assert.equal(state.fullAccess, true);
    assert.equal(state.questionLimit, null);
    assert.equal(state.includesShortNotes, true);
});

test("legacy free exams remain free without a pricing rule", async () => {
    const state = await getExamAccessState(null, exam, mockDb());

    assert.equal(state.accessType, "FREE");
    assert.equal(state.fullAccess, true);
    assert.equal(state.questionLimit, null);
});

test("subject or all-subjects bundle queries unlock exams and exclude short-notes-only purchases", async () => {
    const capturedCalls = [];
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [{
            scopeLevel: "GRADE",
            gradeLevel: 8,
            accessType: "PAID",
            perExamPrice: 50,
            allSubjectsExamPrice: 300,
        }],
        purchase: (args) => {
            capturedCalls.push(args.where);
            return capturedCalls.length === 1
                ? { scopeLevel: "ALL_SUBJECTS", allSubjects: true, includesExams: true, includesShortNotes: false }
                : null;
        },
    }));

    assert.equal(state.fullAccess, true);
    assert.equal(state.includesShortNotes, false);
    assert.equal(state.allSubjectsExamPrice, 300);
    const serialized = JSON.stringify(capturedCalls[0]);
    assert.equal(serialized.includes('"includesExams":true'), true);
    assert.equal(serialized.includes('"allSubjects":true'), true);
    assert.equal(serialized.includes('"scopeLevel":"SUBJECT"'), true);
});

test("short-notes-only purchase does not grant exam access when includesExams is false", async () => {
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [{ scopeLevel: "EXAM", examId: exam.id, accessType: "PAID", perExamPrice: 50 }],
        purchase: { includesExams: false, includesShortNotes: true },
    }));

    assert.equal(state.fullAccess, false);
});

test("studentHasShortNotesAccess matches subject bundles, all-subjects bundles, and grade 12 high-school grades", async () => {
    let capturedWhere = null;
    const allowed = await studentHasShortNotesAccess(
        "student-1",
        "subject-math",
        10,
        mockDb({
            purchase: (args) => {
                capturedWhere = args.where;
                return { id: "purchase-1" };
            },
        })
    );

    assert.equal(allowed, true);
    assert.equal(capturedWhere.includesShortNotes, true);
    const subjectBranch = capturedWhere.OR.find((c) => c.scopeLevel === "SUBJECT");
    const gradeBranch = subjectBranch.AND.find((c) =>
        Array.isArray(c.OR) && c.OR.some((item) => item.gradeLevel)
    );
    assert.deepEqual(gradeBranch.OR[0].gradeLevel.in, [10, 12]);
});

test("isShortNotesPaidFromRules keeps notes FREE by default and respects explicit SUBJECT rules", () => {
    const rules = [
        {
            scopeLevel: "GRADE",
            gradeLevel: 12,
            accessType: "PAID",
            shortNotesAccess: "PAID",
            shortNotesPrice: 120,
            updatedAt: new Date("2026-01-01"),
        },
        {
            scopeLevel: "SUBJECT",
            subjectId: "subject-paid",
            gradeLevel: 12,
            accessType: "FREE",
            shortNotesAccess: "PAID",
            shortNotesPrice: 50,
            updatedAt: new Date("2026-01-02"),
        },
        {
            scopeLevel: "SUBJECT",
            subjectId: "subject-free",
            gradeLevel: 12,
            accessType: "PAID",
            shortNotesAccess: "FREE",
            shortNotesPrice: 0,
            updatedAt: new Date("2026-01-02"),
        },
    ];

    assert.equal(isShortNotesPaidFromRules("subject-math", 10, rules), false);
    assert.equal(isShortNotesPaidFromRules("subject-paid", 12, rules), true);
    assert.equal(isShortNotesPaidFromRules("subject-free", 12, rules), false);
});

test("GRADE rule provides default price without forcing exams to PAID", async () => {
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [{
            scopeLevel: "GRADE",
            gradeLevel: 8,
            accessType: "PAID",
            perExamPrice: 45,
            subjectExamsPrice: 300,
        }],
    }));

    assert.equal(state.accessType, "FREE");
    assert.equal(state.fullAccess, true);
    assert.equal(state.perExamPrice, 45);
    assert.equal(state.subjectExamsPrice, 300);
});

test("PAID exam without custom price inherits GRADE default price", async () => {
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 8,
                accessType: "FREE",
                perExamPrice: 45,
                subjectExamsPrice: 300,
            },
            {
                scopeLevel: "EXAM",
                examId: exam.id,
                accessType: "PAID",
                perExamPrice: null,
            },
        ],
    }));

    assert.equal(state.accessType, "PAID");
    assert.equal(state.fullAccess, false);
    assert.equal(state.perExamPrice, 45);
    assert.equal(state.subjectExamsPrice, 300);
});

test("PREVIEW exam uses preview default price when set and falls back to PAID default", async () => {
    const withPreviewPrice = await getExamAccessState("student-1", exam, mockDb({
        rules: [
            {
                scopeLevel: "GRADE",
                gradeLevel: 8,
                accessType: "FREE",
                perExamPrice: 45,
                previewPerExamPrice: 30,
                subjectExamsPrice: 250,
                previewSubjectExamsPrice: null,
            },
            {
                scopeLevel: "EXAM",
                examId: exam.id,
                accessType: "PREVIEW",
                perExamPrice: null,
            },
        ],
    }));

    assert.equal(withPreviewPrice.accessType, "PREVIEW");
    assert.equal(withPreviewPrice.perExamPrice, 30);
    assert.equal(withPreviewPrice.subjectExamsPrice, 250);
});

test("YEAR bundle query unlocks any subject exam matching year and grade", async () => {
    const capturedCalls = [];
    const state = await getExamAccessState("student-1", exam, mockDb({
        rules: [{
            scopeLevel: "GRADE",
            gradeLevel: 8,
            accessType: "PAID",
            perExamPrice: 50,
            yearExamsPrice: 200,
        }],
        purchase: (args) => {
            capturedCalls.push(args.where);
            return { scopeLevel: "YEAR", year: 2025, gradeLevel: 8, includesExams: true, includesShortNotes: false };
        },
    }));

    assert.equal(state.fullAccess, true);
    assert.equal(state.yearExamsPrice, 200);
    const serialized = JSON.stringify(capturedCalls[0]);
    assert.equal(serialized.includes('"scopeLevel":"YEAR"'), true);
    assert.equal(serialized.includes('"year":2025'), true);
});
