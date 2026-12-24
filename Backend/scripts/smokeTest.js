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
    let customFilter = null;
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
                customFilter = {
                    subjectId: subject.id,
                    years: accessible.year ? [accessible.year] : undefined,
                };
                console.log(`INFO  Selected exam "${accessible.title}" (${examId})`);
                break;
            }
        }
    }

    if (examId) {
        let started = await request("POST", `/national-exams/${examId}/start`, { token });
        assertOk(`POST /national-exams/${examId}/start`, started, [200]);
        let { attemptId, status, questions, timeRemainingSeconds } = started.data || {};
        if (attemptId && status === "IN_PROGRESS" && (timeRemainingSeconds ?? 1) <= 0) {
            console.log(`INFO  Resumed attempt ${attemptId} expired; submitting and starting a fresh retake`);
            await request("POST", `/national-exams/attempts/${attemptId}/submit`, {
                token,
                body: { answers: [] },
            });
            started = await request("POST", `/national-exams/${examId}/retake`, { token });
            assertOk(`POST /national-exams/${examId}/retake`, started, [200, 201]);
            ({ attemptId, status, questions, timeRemainingSeconds } = started.data || {});
        }
        if (attemptId && status === "IN_PROGRESS" && Array.isArray(questions) && questions.length > 0) {
            const firstQ = questions[0];
            const firstOpt = firstQ.options?.[0];
            let save = await request("PUT", `/national-exams/attempts/${attemptId}/save-progress`, {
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
            if (save.status === 400 && save.data?.timeExpired) {
                console.log(`INFO  Attempt ${attemptId} hit server grace expiry; submitting and retrying`);
                await request("POST", `/national-exams/attempts/${attemptId}/submit`, {
                    token,
                    body: { answers: [] },
                });
                started = await request("POST", `/national-exams/${examId}/retake`, { token });
                assertOk(`POST /national-exams/${examId}/retake`, started, [200, 201]);
                ({ attemptId, status, questions, timeRemainingSeconds } = started.data || {});
                save = await request("PUT", `/national-exams/attempts/${attemptId}/save-progress`, {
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
            }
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

    // 7. Custom exam history & full parity flow
    const customHistory = await request("GET", "/student/custom-exams/history", { token });
    assertOk("GET /student/custom-exams/history", customHistory, [200]);

    if (customFilter?.subjectId && customFilter?.years?.length > 0) {
        const cStart = await request("POST", "/student/custom-exams/start", {
            token,
            body: {
                subjectId: customFilter.subjectId,
                years: customFilter.years,
                limit: 3,
            },
        });
        assertOk("POST /student/custom-exams/start (default timer)", cStart, [201]);
        const cAttemptId = cStart.data?.attemptId;
        const cQuestions = cStart.data?.questions || [];
        const expectedDuration = Math.max(1, cQuestions.length * 2);
        if (!cAttemptId || cQuestions.length === 0) {
            throw new Error("Custom exam start returned no attemptId or questions");
        }
        if (cStart.data?.durationMinutes !== expectedDuration) {
            throw new Error(
                `Expected default durationMinutes=${expectedDuration}, got ${cStart.data?.durationMinutes}`
            );
        }
        if (!Array.isArray(cStart.data?.savedAnswers) || cStart.data.savedAnswers.length !== 0) {
            throw new Error("Expected savedAnswers: [] on custom exam start");
        }
        console.log(`PASS  Custom exam default timer (${expectedDuration} min for ${cQuestions.length} Qs)`);

        const cq = cQuestions[0];
        const cOpt = cq.options?.[0];
        const cSave = await request("PUT", `/student/custom-exams/${cAttemptId}/save-progress`, {
            token,
            body: {
                timeRemainingSeconds: Math.max(0, (cStart.data.timeRemainingSeconds || 120) - 5),
                answers: [
                    {
                        questionId: cq.id,
                        selectedOptionId: cOpt?.id || null,
                        textResponse: null,
                        isFlagged: true,
                    },
                ],
            },
        });
        assertOk("PUT /student/custom-exams/:id/save-progress (1 flagged answer)", cSave, [200]);

        const cGet = await request("GET", `/student/custom-exams/${cAttemptId}`, { token });
        assertOk("GET /student/custom-exams/:id (resume state)", cGet, [200]);
        if (!Array.isArray(cGet.data?.savedAnswers) || cGet.data.savedAnswers.length !== 1) {
            throw new Error(`Expected 1 savedAnswer on resume, got ${JSON.stringify(cGet.data?.savedAnswers)}`);
        }
        if (cGet.data.savedAnswers[0].isFlagged !== true) {
            throw new Error("Expected savedAnswer.isFlagged === true");
        }
        if (typeof cGet.data?.elapsedSeconds !== "number" || !cGet.data?.startedAt) {
            throw new Error("Expected authoritative elapsedSeconds and startedAt on resume");
        }
        console.log("PASS  Custom exam resume returns savedAnswers (isFlagged) + timer fields");

        const cPause = await request("POST", `/student/custom-exams/${cAttemptId}/pause`, { token });
        assertOk("POST /student/custom-exams/:id/pause", cPause, [200]);
        if (cPause.data?.status !== "PAUSED") {
            throw new Error(`Expected status=PAUSED, got ${cPause.data?.status}`);
        }

        const cRetakeConflict = await request("POST", `/student/custom-exams/${cAttemptId}/retake`, { token });
        assertOk("POST /student/custom-exams/:id/retake (blocked while paused)", cRetakeConflict, [409]);

        const cResume = await request("POST", `/student/custom-exams/${cAttemptId}/resume`, { token });
        assertOk("POST /student/custom-exams/:id/resume", cResume, [200]);
        if (cResume.data?.status !== "IN_PROGRESS") {
            throw new Error(`Expected status=IN_PROGRESS, got ${cResume.data?.status}`);
        }

        const cSubmit = await request("POST", `/student/custom-exams/${cAttemptId}/submit`, {
            token,
            body: { answers: [] },
        });
        assertOk("POST /student/custom-exams/:id/submit (merges saved answer)", cSubmit, [200]);
        const merged = (cSubmit.data?.review || []).find((r) => r.questionId === cq.id);
        if (!merged || merged.isFlagged !== true || (cOpt?.id && merged.selectedOptionId !== cOpt.id)) {
            throw new Error("Submitted custom exam did not merge previously saved flagged answer");
        }
        console.log("PASS  Custom exam submit merged saved answer + isFlagged");

        const cRetake = await request("POST", `/student/custom-exams/${cAttemptId}/retake`, { token });
        assertOk("POST /student/custom-exams/:id/retake (fresh attempt)", cRetake, [201]);
        if (!cRetake.data?.attemptId || cRetake.data.attemptId === cAttemptId) {
            throw new Error("Retake did not create a new attemptId");
        }
        if (cRetake.data.status !== "IN_PROGRESS" || cRetake.data.savedAnswers?.length !== 0) {
            throw new Error("Retake did not return fresh IN_PROGRESS state with empty savedAnswers");
        }
        console.log(`PASS  Custom exam retake created fresh attempt ${cRetake.data.attemptId}`);
    } else {
        console.log("SKIP  No accessible subject/year found for custom exam parity smoke test");
    }

    console.log("\nALL SMOKE TESTS PASSED");
};

main().catch((err) => {
    console.error("\nSMOKE TEST FAILED:", err.message);
    process.exit(1);
});
