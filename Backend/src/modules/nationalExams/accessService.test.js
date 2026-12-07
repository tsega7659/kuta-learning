import assert from "node:assert/strict";
import test from "node:test";
import { getExamAccessState } from "./accessService.js";

const exam = {
    id: "exam-1",
    subjectId: "subject-1",
    gradeLevel: 8,
    year: 2025,
    isPremium: false,
};

const mockDb = ({ rules = [], purchase = null, schoolAccess = null } = {}) => ({
    examPricingRule: { findMany: async () => rules },
    studentExamPurchase: { findFirst: async () => purchase },
    studentExamAccess: { findFirst: async () => schoolAccess },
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
