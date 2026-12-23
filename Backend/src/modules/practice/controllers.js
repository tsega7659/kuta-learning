import { prisma } from "../../prisma.js";


export const getRandomQuestion = async (req, res) => {
    try {
        const questions = await prisma.question.findMany({
            where: {
                type: { in: ['SINGLE_CHOICE', 'TRUE_FALSE', 'MULTIPLE_CHOICE'] }
            },
            include: { options: true }
        });

        if (questions.length === 0) {
            const n1 = Math.floor(Math.random() * 8) + 3;
            const n2 = Math.floor(Math.random() * 8) + 3;
            const correct = n1 * n2;
            const wrong1 = correct + (Math.random() > 0.5 ? 2 : -2);
            const wrong2 = correct + (Math.random() > 0.5 ? 4 : -4);
            const wrong3 = correct + 6;
            const opts = [
                { id: 'correct', text: `${correct}` },
                { id: 'w1', text: `${wrong1}` },
                { id: 'w2', text: `${wrong2}` },
                { id: 'w3', text: `${wrong3}` },
            ].sort(() => Math.random() - 0.5);

            return res.json({
                id: `math-gate-${n1}-${n2}-${correct}`,
                text: `Parent Verification: What is ${n1} × ${n2}?`,
                type: 'SINGLE_CHOICE',
                options: opts
            });
        }

        const randomQ = questions[Math.floor(Math.random() * questions.length)];

        const safeOptions = randomQ.options.map(o => ({
            id: o.id,
            text: o.text,
            imageUrl: o.imageUrl
        }));

        res.json({
            id: randomQ.id,
            text: randomQ.text,
            type: randomQ.type,
            options: safeOptions
        });
    } catch (err) {
        const n1 = 7;
        const n2 = 8;
        res.json({
            id: `math-gate-${n1}-${n2}-56`,
            text: `Parent Verification: What is ${n1} × ${n2}?`,
            type: 'SINGLE_CHOICE',
            options: [
                { id: 'correct', text: '56' },
                { id: 'w1', text: '48' },
                { id: 'w2', text: '54' },
                { id: 'w3', text: '64' }
            ].sort(() => Math.random() - 0.5)
        });
    }
};

export const verifyRandomQuestion = async (req, res) => {
    const { questionId, selectedOptionId, selectedOptionIds } = req.body || {};
    try {
        if (!questionId || typeof questionId !== 'string') {
            return res.status(400).json({ message: "questionId is required" });
        }
        if (questionId.startsWith('math-gate-')) {
            const isCorrect = selectedOptionId === 'correct';
            return res.json({ isCorrect });
        }

        const question = await prisma.question.findUnique({
            where: { id: questionId },
            include: { options: true }
        });

        if (!question) return res.status(404).json({ message: "Not found" });

        const correctOpts = question.options.filter(o => o.isCorrect);
        let isCorrect = false;

        if (question.type === 'MULTIPLE_CHOICE') {
            const cIds = correctOpts.map(o => o.id).sort();
            const sIds = Array.isArray(selectedOptionIds)
                ? [...new Set(selectedOptionIds.filter(id => typeof id === 'string'))].sort()
                : [];
            isCorrect = cIds.length > 0 && JSON.stringify(cIds) === JSON.stringify(sIds);
        } else {
            const correctId = correctOpts[0]?.id;
            isCorrect = Boolean(correctId) && selectedOptionId === correctId;
        }

        res.json({ isCorrect });
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};


export const getPracticeTopics = async (req, res) => {
    try {
        const topics = await prisma.topic.findMany({
            include: {
                chapter: {
                    include: { course: true }
                },
                quiz: {
                    where: { quizType: "BANK" },
                    include: { questions: { select: { id: true } } }
                }
            }
        });

        const practiceTopics = topics
            .map(t => {
                const totalQuestions = t.quiz.reduce((acc, q) => acc + q.questions.length, 0);
                return {
                    id: t.id,
                    title: t.title,
                    description: t.description,
                    courseTitle: t.chapter.course.title,
                    chapterTitle: t.chapter.title,
                    totalQuestions,
                };
            })
            .filter(t => t.totalQuestions > 0);

        res.json(practiceTopics);
    } catch (err) {
        console.error("Error fetching practice topics:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const startPracticeModule = async (req, res) => {
    const studentId = req.user.userId;
    const { topicId } = req.params;

    try {
        const topic = await prisma.topic.findUnique({
            where: { id: topicId },
            include: {
                quiz: {
                    where: { quizType: "BANK" },
                    include: {
                        questions: {
                            include: { options: true }
                        }
                    }
                }
            }
        });

        if (!topic) return res.status(404).json({ message: "Topic not found" });

        let allQuestions = [];
        topic.quiz.forEach(q => allQuestions.push(...q.questions));

        if (allQuestions.length === 0) {
            return res.status(400).json({ message: "No questions available for this topic" });
        }

        allQuestions = allQuestions.sort(() => 0.5 - Math.random()).slice(0, 10);

        const maxScore = allQuestions.length;

        const attempt = await prisma.practiceAttempt.create({
            data: {
                studentId,
                topicId,
                score: 0,
                maxScore,
                passed: false,
                submittedAt: null,
                answers: {
                    create: allQuestions.map(q => ({
                        questionId: q.id,
                        selectedOptionId: null,
                        textResponse: null,
                        isCorrect: false
                    }))
                }
            }
        });

        res.status(201).json({ attemptId: attempt.id });
    } catch (err) {
        console.error("Error creating practice attempt:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};


export const getPracticeAttempt = async (req, res) => {
    try {
        const attempt = await prisma.practiceAttempt.findUnique({
            where: { id: req.params.attemptId },
            include: {
                topic: true,
                answers: {
                    include: {
                        question: {
                            include: { options: true }
                        }
                    }
                }
            }
        });

        if (!attempt) return res.status(404).json({ message: "Attempt not found" });
        if (attempt.studentId !== req.user.userId) return res.status(403).json({ message: "Forbidden" });

        const isSubmitted = !!attempt.submittedAt;
        const payload = {
            id: attempt.id,
            topic: attempt.topic,
            score: attempt.score,
            maxScore: attempt.maxScore,
            correctAnswers: attempt.correctAnswers,
            passed: attempt.passed,
            percentage: attempt.maxScore ? Math.round((attempt.score / attempt.maxScore) * 100) : 0,
            questions: attempt.answers.map(ans => {
                const q = {
                    id: ans.question.id,
                    type: ans.question.type,
                    text: ans.question.text,
                    explanation: isSubmitted ? ans.question.explanation : undefined,
                    resourceUrl: ans.question.resourceUrl,
                    options: ans.question.options.map(o => ({
                        id: o.id,
                        text: o.text,
                        imageUrl: o.imageUrl,
                        isCorrect: isSubmitted ? o.isCorrect : undefined
                    })),
                    answer: isSubmitted ? {
                        selectedOptionId: ans.selectedOptionId,
                        textResponse: ans.textResponse,
                        isCorrect: ans.isCorrect
                    } : undefined,
                };
                if (isSubmitted) {
                    q.correctOptions = ans.question.options.filter(o => o.isCorrect);
                }
                return q;
            })
        };

        res.json(payload);
    } catch (err) {
        console.error("Error fetching attempt:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const submitPracticeAttempt = async (req, res) => {
    const { attemptId } = req.params;
    const { answers } = req.body || {};
    if (!Array.isArray(answers)) {
        return res.status(400).json({ message: "Answers must be an array" });
    }
    try {
        const attempt = await prisma.practiceAttempt.findUnique({
            where: { id: attemptId },
            include: { answers: { include: { question: { include: { options: true } } } } }
        });

        if (!attempt) return res.status(404).json({ message: "Attempt not found" });
        if (attempt.studentId !== req.user.userId) return res.status(403).json({ message: "Forbidden" });
        if (attempt.submittedAt) return res.status(400).json({ message: "Already submitted" });

        let score = 0;
        const processedAnswers = [];

        for (const pa of attempt.answers) {
            const q = pa.question;
            const submittedAns = answers.find(a => a && a.questionId === q.id) || {};
            const optionIdSet = new Set(q.options.map(o => o.id));
            const safeSelectedOptionId =
                submittedAns.selectedOptionId && optionIdSet.has(submittedAns.selectedOptionId)
                    ? submittedAns.selectedOptionId
                    : null;
            const rawText = typeof submittedAns.textResponse === "string" ? submittedAns.textResponse : "";

            const correctOpts = q.options.filter(o => o.isCorrect);
            let isCorrect = false;
            let persistedText = typeof submittedAns.textResponse === "string" ? submittedAns.textResponse : null;

            switch (q.type) {
                case "SINGLE_CHOICE":
                case "COLOR_MATCH":
                case "TRUE_FALSE": {
                    const correctId = correctOpts[0]?.id;
                    isCorrect = Boolean(correctId) && safeSelectedOptionId === correctId;
                    break;
                }
                case "MULTIPLE_CHOICE": {
                    const cIds = correctOpts.map(o => o.id).sort();
                    const sIds = Array.isArray(submittedAns.selectedOptionIds)
                        ? [...new Set(submittedAns.selectedOptionIds.filter(id => optionIdSet.has(id)))].sort()
                        : [];
                    isCorrect = cIds.length > 0 && JSON.stringify(cIds) === JSON.stringify(sIds);
                    if (!persistedText && sIds.length > 0) {
                        persistedText = JSON.stringify(sIds);
                    }
                    break;
                }
                case "MATCHING": {
                    const correctPairs = {};
                    for (const opt of q.options) {
                        const ans = opt.imageUrl?.startsWith("match::") ? opt.imageUrl.replace("match::", "") : "";
                        if (ans) correctPairs[opt.id] = ans.toLowerCase().trim();
                    }
                    try {
                        const sub =
                            typeof submittedAns.textResponse === "string"
                                ? JSON.parse(submittedAns.textResponse)
                                : submittedAns.textResponse && typeof submittedAns.textResponse === "object" && !Array.isArray(submittedAns.textResponse)
                                    ? submittedAns.textResponse
                                    : null;
                        if (sub && typeof sub === "object" && !Array.isArray(sub)) {
                            const expectedKeys = Object.keys(correctPairs);
                            let allC = expectedKeys.length > 0 && Object.keys(sub).length === expectedKeys.length;
                            for (const [leftId, rightId] of Object.entries(sub)) {
                                if (!correctPairs[leftId]) { allC = false; break; }
                                const rightOpt = q.options.find(o => o.id === rightId);
                                if (!rightOpt) { allC = false; break; }
                                const rText = (rightOpt.imageUrl?.startsWith("match::") ? rightOpt.imageUrl.replace("match::", "") : rightOpt.text || "").toLowerCase().trim();
                                if (correctPairs[leftId] !== rText) { allC = false; break; }
                            }
                            isCorrect = allC;
                            persistedText = JSON.stringify(sub);
                        }
                    } catch { isCorrect = false; }
                    break;
                }
                case "WORD_ORDER":
                case "DRAG_AND_DROP": {
                    const expected = correctOpts[0]?.text?.toUpperCase().trim() || "";
                    isCorrect = Boolean(expected) && rawText.toUpperCase().trim() === expected;
                    break;
                }
                case "FILL_IN_BLANK": {
                    const acceptable = correctOpts.map(o => o.text.toLowerCase().trim()).filter(Boolean);
                    isCorrect = acceptable.length > 0 && acceptable.includes(rawText.toLowerCase().trim());
                    break;
                }
                default: {
                    const correctId = correctOpts[0]?.id;
                    isCorrect = Boolean(correctId) && safeSelectedOptionId === correctId;
                }
            }

            if (isCorrect) score++;

            processedAnswers.push({
                paId: pa.id,
                selectedOptionId: safeSelectedOptionId,
                textResponse: persistedText,
                isCorrect
            });
        }

        const percentage = attempt.maxScore > 0 ? Math.round((score / attempt.maxScore) * 100) : 0;
        const passed = percentage >= 50;
        await prisma.$transaction(async (tx) => {
            const claimed = await tx.practiceAttempt.updateMany({
                where: { id: attemptId, submittedAt: null },
                data: {
                    score,
                    correctAnswers: score,
                    passed,
                    submittedAt: new Date()
                }
            });
            if (claimed.count !== 1) {
                throw new Error("ALREADY_SUBMITTED");
            }
            for (const ans of processedAnswers) {
                await tx.practiceAnswer.update({
                    where: { id: ans.paId },
                    data: {
                        selectedOptionId: ans.selectedOptionId,
                        textResponse: ans.textResponse,
                        isCorrect: ans.isCorrect
                    }
                });
            }
        });

        res.json({ id: attempt.id, score, maxScore: attempt.maxScore, passed });
    } catch (err) {
        if (err.message === "ALREADY_SUBMITTED") {
            return res.status(400).json({ message: "Already submitted" });
        }
        console.error("Error submitting practice attempt:", err);
        res.status(500).json({ message: "Server error" });
    }
};

export const getPreviewQuestions = async (req, res) => {
    try {
        const { topicIds } = req.body || {};
        if (!Array.isArray(topicIds)) return res.json([]);
        const safeTopicIds = topicIds.filter(id => typeof id === "string" && id.trim());
        if (safeTopicIds.length === 0) return res.json([]);
        const questions = await prisma.question.findMany({
            where: { quiz: { topicId: { in: safeTopicIds }, quizType: "BANK" } },
            include: { options: true }
        });
        res.json(questions);
    } catch (err) {
        console.error("Preview fail:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};
