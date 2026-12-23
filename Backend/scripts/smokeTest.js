/**
 * Live end-to-end API smoke test for Kuta Learning National Exam Preparation flow.
 *
 * Usage (run against a staging/local server before deploying to mobile):
 *   BASE_URL="http://localhost:4000/api" \
 *   STUDENT_EMAIL="student@example.com" \
 *   STUDENT_PASSWORD="password" \
 *   node scripts/smokeTest.js
 *
 * Optional:
 *   EXAM_ID="<uuid>"  # override auto-selected accessible exam
 */

const BASE_URL = (process.env.BASE_URL || "http://localhost:4000/api").replace(/\/+$/, "");
const STUDENT_EMAIL = process.env.STUDENT_EMAIL;
const STUDENT_PASSWORD = process.env.STUDENT_PASSWORD;
const EXPLICIT_EXAM_ID = process.env.EXAM_ID || null;

if (!STUDENT_EMAIL || !STUDENT_PASSWORD) {
    console.error("Set STUDENT_EMAIL and STUDENT_PASSWORD before running scripts/smokeTest.js");
    process.exit(1);
}

const request = async (method, path, { token, body } = {}) => {
    const res = await fetch(`${BASE_URL}${path}`, {
        method,
        headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = { raw: text };
    }
    return { status: res.status, data: json };
};

const assertOk = (label, res, expectedStatuses = [200]) => {
    if (!expectedStatuses.includes(res.status)) {
        throw new Error(`${label} failed (${res.status}): ${JSON.stringify(res.data)}`);
    }
    console.log(`PASS  ${label} -> ${res.status}`);
};

const main = async () => {
    // 1. Health check
    const health = await request("GET", "/health");
    assertOk("GET /health", health, [200]);

    // 2. Login
    const login = await request("POST", "/auth/login", {
        body: { email: STUDENT_EMAIL, password: STUDENT_PASSWORD },
    });
    assertOk("POST /auth/login", login, [200]);
    const token = login.data?.token;
    if (!token) throw new Error("No token returned from login");

    // 3. Dashboard & subjects
    const me = await request("GET", "/auth/me", { token });
    assertOk("GET /auth/me", me, [200]);

    const dashboard = await request("GET", "/national-exams/dashboard", { token });
    assertOk("GET /national-exams/dashboard", dashboard, [200]);

    const years = await request("GET", "/national-exams/years", { token });
    assertOk("GET /national-exams/years", years, [200]);

    if (years.data?.years?.length > 0) {
        const firstYear = years.data.years[0].year;
        const yearExams = await request("GET", `/national-exams/years/${firstYear}/exams`, { token });
        assertOk(`GET /national-exams/years/${firstYear}/exams`, yearExams, [200]);
    }

    // 4. Short notes & pricing
    const notesSubjects = await request("GET", "/short-notes/subjects", { token });
    assertOk("GET /short-notes/subjects", notesSubjects, [200]);

    const notesPricing = await request("GET", "/short-notes/pricing", { token });
    assertOk("GET /short-notes/pricing", notesPricing, [200]);

    // 5. Bookmarks toggle (handles null metadata safely)
    const bookmark = await request("POST", "/bookmarks/toggle", {
        token,
        body: { type: "EXAM_QUESTION", itemId: "smoke-test-item", metadata: null },
    });
    assertOk("POST /bookmarks/toggle (add)", bookmark, [200, 201]);
    const bookmarkRemove = await request("POST", "/bookmarks/toggle", {
        token,
        body: { type: "EXAM_QUESTION", itemId: "smoke-test-item" },
    });
    assertOk("POST /bookmarks/toggle (remove)", bookmarkRemove, [200]);

    // 6. Pick an exam across all subjects and verify start -> save-progress (with 1 answer!) -> results protection
    let examId = EXPLICIT_EXAM_ID;
    const subjects = dashboard.data?.subjects || [];
    if (!examId && subjects.length > 0) {
        for (const subject of subjects) {
            const subjExams = await request("GET", `/national-exams/subjects/${subject.id}/exams`, { token });
            assertOk(`GET /national-exams/subjects/${subject.id}/exams`, subjExams, [200]);
            const accessible = (subjExams.data?.exams || []).find(
                (e) => e.canAccess && (e.totalQuestions ?? 0) > 0
            );
            if (accessible) {
                examId = accessible.id;
                console.log(`INFO  Selected exam "${accessible.title}" (${examId})`);
                break;
            }
        }
    }

    if (examId) {
        const started = await request("POST", `/national-exams/${examId}/start`, { token });
        assertOk(`POST /national-exams/${examId}/start`, started, [200]);
        const { attemptId, status, questions, timeRemainingSeconds } = started.data || {};
        if (attemptId && status === "IN_PROGRESS" && Array.isArray(questions) && questions.length > 0) {
            const firstQ = questions[0];
            const firstOpt = firstQ.options?.[0];
            const save = await request("PUT", `/national-exams/attempts/${attemptId}/save-progress`, {
                token,
                body: {
                    timeRemainingSeconds: Math.max(0, (timeRemainingSeconds || 600) - 5),
                    answers: [
                        {
                            questionId: firstQ.id,
                            selectedOptionId: firstOpt?.id || null,
                            textResponse: null,
                            isFlagged: false,
                        },
                    ],
                },
            });
            assertOk("PUT /national-exams/attempts/:id/save-progress (1 answer)", save, [200]);

            const leakCheck = await request("GET", `/national-exams/attempts/${attemptId}`, { token });
            if (leakCheck.status === 200) {
                throw new Error("Security regression: in-progress attempt returned results!");
            }
            console.log(`PASS  In-progress attempt blocks result leak -> ${leakCheck.status}`);
        } else {
            console.log(`SKIP  Exam ${examId} is status=${status} (not IN_PROGRESS with questions)`);
        }
    } else {
        console.log("SKIP  No accessible exam found for start/save-progress smoke test");
    }

    // 7. Custom exam history
    const customHistory = await request("GET", "/student/custom-exams/history", { token });
    assertOk("GET /student/custom-exams/history", customHistory, [200]);

    console.log("\nALL SMOKE TESTS PASSED");
};

main().catch((err) => {
    console.error("\nSMOKE TEST FAILED:", err.message);
    process.exit(1);
});
