import { prisma } from "../../prisma.js";
import {
    deleteLocalFiles,
    extractUploadUrlsFromText,
} from "../../services/localStorageService.js";
import { studentHasShortNotesAccess } from "../nationalExams/accessService.js";

// Helper to determine student's effective grade and stream
const getStudentContext = async (req) => {
    let gradeLevel = req.query.gradeLevel ? parseInt(req.query.gradeLevel, 10) : null;
    let stream = req.query.stream ? req.query.stream.toUpperCase() : null;

    if (req.user && req.user.role === "STUDENT") {
        const profile = await prisma.studentProfile.findUnique({
            where: { userId: req.user.id }
        });
        if (profile) {
            if (!gradeLevel) gradeLevel = profile.gradeLevel;
            if (!stream) stream = profile.stream;
        }
    }

    return { gradeLevel: gradeLevel || 12, stream: stream || "NATURAL" };
};

export const getShortNoteTopics = async (req, res) => {
    try {
        const subjectId = String(req.query.subjectId || "");
        const gradeLevel = Number(req.query.gradeLevel);

        if (!subjectId || !req.query.gradeLevel || !Number.isInteger(gradeLevel)) {
            return res.status(400).json({
                message: "subjectId and a valid gradeLevel are required",
            });
        }

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId },
            select: { id: true, name: true, gradeLevels: true },
        });
        if (!subject) return res.status(404).json({ message: "Subject not found" });
        if (!subject.gradeLevels.includes(gradeLevel)) {
            return res.status(400).json({
                message: "This subject is not available for the selected grade",
            });
        }

        const topics = await prisma.examTopic.findMany({
            where: {
                subjectId,
                gradeLevel,
            },
            orderBy: { name: "asc" },
            include: { _count: { select: { questions: true } } },
        });

        res.json({
            subject,
            gradeLevel,
            topics: topics.map((topic) => ({
                id: topic.id,
                name: topic.name,
                questionCount: topic._count.questions,
            })),
        });
    } catch (err) {
        console.error("Get short-note topics error:", err);
        res.status(500).json({ message: "Failed to load aligned exam topics" });
    }
};

export const createShortNoteTopic = async (req, res) => {
    try {
        const subjectId = String(req.body?.subjectId || "");
        const gradeLevel = Number(req.body?.gradeLevel);
        const name = String(req.body?.name || "").trim();

        if (!name || !subjectId || !Number.isInteger(gradeLevel) || gradeLevel <= 0) {
            return res.status(400).json({ message: "Topic name, subject, and valid grade level are required." });
        }

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId },
            select: { id: true, gradeLevels: true },
        });
        if (!subject) return res.status(404).json({ message: "Subject not found." });
        if (!subject.gradeLevels.includes(gradeLevel)) {
            return res.status(400).json({ message: "This subject is not available for the selected grade." });
        }

        const normalizedName = name.toLowerCase().replace(/\s+/g, " ");
        const topic = await prisma.examTopic.upsert({
            where: {
                gradeLevel_subjectId_normalizedName: {
                    gradeLevel,
                    subjectId,
                    normalizedName,
                },
            },
            update: {},
            create: {
                name,
                normalizedName,
                gradeLevel,
                subjectId,
            },
            include: { _count: { select: { questions: true } } },
        });

        res.status(201).json({
            topic: {
                id: topic.id,
                name: topic.name,
                normalizedName: topic.normalizedName,
                gradeLevel: topic.gradeLevel,
                subjectId: topic.subjectId,
                questionCount: topic._count.questions,
            },
        });
    } catch (err) {
        console.error("Create short-note topic error:", err);
        res.status(500).json({ message: "Failed to create topic" });
    }
};

export const getShortNoteRecommendations = async (req, res) => {
    try {
        const topicId = String(req.query.topicId || "");
        if (!topicId) return res.status(400).json({ message: "topicId is required" });

        const [profile, topic] = await Promise.all([
            prisma.studentProfile.findUnique({
                where: { userId: req.user.id },
                select: { gradeLevel: true },
            }),
            prisma.examTopic.findUnique({
                where: { id: topicId },
                include: {
                    subject: { select: { id: true, name: true, code: true } },
                    _count: { select: { questions: true } },
                },
            }),
        ]);
        if (!topic || topic._count.questions === 0) {
            return res.status(404).json({ message: "Aligned exam topic not found" });
        }
        if (!profile?.gradeLevel) {
            return res.status(403).json({ message: "Complete your student profile first" });
        }

        const allowedGrades =
            profile.gradeLevel === 12 ? [9, 10, 11, 12] : [profile.gradeLevel];
        if (!allowedGrades.includes(topic.gradeLevel)) {
            return res.status(403).json({
                message: "This topic is not available for your grade",
            });
        }

        const [canReadPremiumNotes, notes] = await Promise.all([
            studentHasShortNotesAccess(
                req.user.id,
                topic.subjectId,
                topic.gradeLevel
            ),
            prisma.shortNote.findMany({
                where: {
                    topicId,
                    chapter: {
                        subjectId: topic.subjectId,
                        gradeLevel: topic.gradeLevel,
                    },
                },
                orderBy: [{ chapter: { order: "asc" } }, { order: "asc" }],
                include: {
                    chapter: {
                        select: {
                            id: true,
                            title: true,
                            gradeLevel: true,
                            isPremium: true,
                        },
                    },
                },
            }),
        ]);

        res.json({
            topic: {
                id: topic.id,
                name: topic.name,
                gradeLevel: topic.gradeLevel,
                subject: topic.subject,
            },
            recommendations: notes.map((note) => ({
                id: note.id,
                title: note.title,
                subtitle: note.subtitle,
                description: note.description,
                topicId: note.topicId,
                isPremium: note.isPremium || note.chapter.isPremium,
                isAccessible:
                    canReadPremiumNotes ||
                    (!note.isPremium && !note.chapter.isPremium),
                format: note.pdfUrl ? "PDF" : "TEXT",
                chapter: note.chapter,
            })),
        });
    } catch (err) {
        console.error("Get short-note recommendations error:", err);
        res.status(500).json({ message: "Failed to load short-note recommendations" });
    }
};

// ── GET /api/short-notes/subjects ─────────────────────────────────────────────
// Screen 7: List of subjects for short notes
export const getShortNotesSubjects = async (req, res) => {
    try {
        const { gradeLevel, stream } = await getStudentContext(req);

        // Grade 12 students access High School curriculum (Grades 9, 10, 11, 12)
        // Grade 6 or 8 students access their specific primary curriculum
        const targetGradeLevels = gradeLevel === 12 ? [9, 10, 11, 12] : [gradeLevel];
        const curriculumType = gradeLevel === 12 ? "High School Curriculum" : "Primary School Curriculum";

        const subjects = await prisma.examSubject.findMany({
            where: {
                gradeLevels: { hasSome: targetGradeLevels },
                OR: [
                    { stream: null },
                    { stream: "COMMON" },
                    { stream: stream }
                ]
            },
            orderBy: { order: "asc" },
            include: {
                chapters: {
                    where: {
                        gradeLevel: { in: targetGradeLevels },
                        OR: [
                            { stream: null },
                            { stream: "COMMON" },
                            { stream: stream }
                        ]
                    },
                    select: { id: true, gradeLevel: true }
                }
            }
        });

        const formatted = subjects.map(sub => {
            const totalChapters = sub.chapters.length;
            const gradeBadge = gradeLevel === 12 ? "Grades 9-12" : `Grade ${gradeLevel}`;

            return {
                id: sub.id,
                name: sub.name,
                code: sub.code,
                stream: sub.stream,
                description: sub.description,
                icon: sub.icon,
                color: sub.color,
                gradeBadge,
                curriculumType,
                totalChapters,
                availableGrades: sub.gradeLevels.filter(level => targetGradeLevels.includes(level)),
            };
        });

        res.json({
            curriculumType,
            studentGrade: gradeLevel,
            stream,
            subjects: formatted
        });
    } catch (err) {
        console.error("Error in getShortNotesSubjects:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/short-notes/subjects/:subjectId ──────────────────────────────────
// Screen 8: Notes overview for a subject
// If grade 6 or 8: directly returns chapters
// If grade 12: returns available grades [9, 10, 11, 12] and chapters for the active grade (default grade 12 or query ?grade=X)
export const getSubjectNoteDetails = async (req, res) => {
    const { subjectId } = req.params;
    const studentId = req.user?.id;

    try {
        const { gradeLevel: studentGrade, stream } = await getStudentContext(req);

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId }
        });

        if (!subject) {
            return res.status(404).json({ message: "Subject not found" });
        }

        // Determine available grades and whether grade selection UI should be shown
        let availableGrades = [];
        let requiresGradeSelection = false;
        let selectedGrade = studentGrade;

        if (studentGrade === 12) {
            // High school entrance exam prep spans Grades 9, 10, 11, and 12
            availableGrades = [9, 10, 11, 12];
            requiresGradeSelection = true;
            // Allow caller to pass ?grade=10, default to 12
            if (req.query.grade) {
                const requestedGrade = parseInt(req.query.grade, 10);
                if (availableGrades.includes(requestedGrade)) {
                    selectedGrade = requestedGrade;
                }
            }
        } else {
            // For Grade 6 or Grade 8
            availableGrades = [studentGrade];
            requiresGradeSelection = false;
            selectedGrade = studentGrade;
        }

        // Fetch chapters for the selected grade
        const chapters = await prisma.noteChapter.findMany({
            where: {
                subjectId,
                gradeLevel: selectedGrade,
                OR: [
                    { stream: null },
                    { stream: "COMMON" },
                    { stream: stream }
                ]
            },
            orderBy: { order: "asc" },
            include: {
                progress: studentId ? {
                    where: { studentId },
                    take: 1
                } : false,
                notes: {
                    orderBy: { order: "asc" },
                    include: { topic: { select: { id: true, name: true } } },
                }
            }
        });

        const canReadPremiumNotes =
            req.user?.role !== "STUDENT" ||
            await studentHasShortNotesAccess(studentId, subjectId, selectedGrade);

        // Compute total chapter bundle download info
        const totalSizeMB = (chapters.length * 5.2).toFixed(1); // Approximate or calculate

        const formattedChapters = chapters.map(ch => {
            const prog = ch.progress?.[0];
            return {
                id: ch.id,
                title: ch.title,
                subtitle: ch.subtitle,
                description: ch.description,
                order: ch.order,
                gradeLevel: ch.gradeLevel,
                stream: ch.stream,
                pdfUrl: canReadPremiumNotes || !ch.isPremium ? ch.pdfUrl : null,
                fileSize: ch.fileSize || "4.5 MB",
                isPremium: ch.isPremium,
                isRead: prog?.isRead || false,
                readPercentage: prog?.readPercentage || 0,
                notes: ch.notes.map(note => ({
                    id: note.id,
                    title: note.title,
                    subtitle: note.subtitle,
                    description: note.description,
                    topicId: note.topicId,
                    topic: note.topic,
                    content:
                        canReadPremiumNotes || (!ch.isPremium && !note.isPremium)
                            ? note.content
                            : null,
                    pdfUrl:
                        canReadPremiumNotes || (!ch.isPremium && !note.isPremium)
                            ? note.pdfUrl
                            : null,
                    fileSize: note.fileSize,
                    order: note.order,
                    learningObjectives: note.learningObjectives,
                    resources: note.resources,
                    isPremium: note.isPremium
                }))
            };
        });

        res.json({
            subject: {
                id: subject.id,
                name: subject.name,
                code: subject.code,
                stream: subject.stream,
                description: subject.description,
            },
            studentGrade,
            selectedGrade,
            requiresGradeSelection,
            availableGrades,
            totalChapters: formattedChapters.length,
            downloadAllUrl: `/api/short-notes/subjects/${subject.id}/download-all?grade=${selectedGrade}`,
            downloadAllSize: `${totalSizeMB} MB`,
            chapters: formattedChapters
        });
    } catch (err) {
        console.error("Error in getSubjectNoteDetails:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/short-notes/chapters/:chapterId ──────────────────────────────────
// Screen 9: Lesson Detail / Reading Chapter Notes
export const getChapterDetail = async (req, res) => {
    const { chapterId } = req.params;
    const studentId = req.user?.id;

    try {
        const chapter = await prisma.noteChapter.findUnique({
            where: { id: chapterId },
            include: {
                subject: {
                    select: { id: true, name: true, code: true, color: true }
                },
                progress: studentId ? {
                    where: { studentId },
                    take: 1
                } : false,
                notes: {
                    orderBy: { order: "asc" },
                    include: { topic: { select: { id: true, name: true } } },
                }
            }
        });

        if (!chapter) {
            return res.status(404).json({ message: "Chapter note not found" });
        }

        const canReadPremiumNotes =
            req.user?.role !== "STUDENT" ||
            await studentHasShortNotesAccess(studentId, chapter.subjectId, chapter.gradeLevel);

        if (chapter.isPremium && !canReadPremiumNotes) {
            return res.status(403).json({
                message: "Purchase the short-notes add-on to access this chapter.",
                isShortNotesPurchaseRequired: true
            });
        }

        const prog = chapter.progress?.[0];

        res.json({
            id: chapter.id,
            title: chapter.title,
            subtitle: chapter.subtitle,
            description: chapter.description,
            gradeLevel: chapter.gradeLevel,
            stream: chapter.stream,
            subject: chapter.subject,
            learningObjectives: chapter.learningObjectives || [],
            content: chapter.content || "",
            resources: chapter.resources || [],
            pdfUrl: chapter.pdfUrl,
            fileSize: chapter.fileSize,
            isPremium: chapter.isPremium,
            notes: chapter.notes.map(note => ({
                id: note.id,
                title: note.title,
                subtitle: note.subtitle,
                description: note.description,
                topicId: note.topicId,
                topic: note.topic,
                content: canReadPremiumNotes || !note.isPremium ? note.content : null,
                pdfUrl: canReadPremiumNotes || !note.isPremium ? note.pdfUrl : null,
                fileSize: note.fileSize,
                order: note.order,
                learningObjectives: note.learningObjectives,
                resources: note.resources,
                isPremium: note.isPremium
            })),
            readProgress: {
                isRead: prog?.isRead || false,
                readPercentage: prog?.readPercentage || 0,
                completedAt: prog?.completedAt || null,
            }
        });
    } catch (err) {
        console.error("Error in getChapterDetail:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── POST /api/short-notes/chapters/:chapterId/progress ─────────────────────────
// Update reading progress for a chapter
export const updateChapterReadProgress = async (req, res) => {
    const { chapterId } = req.params;
    const { readPercentage = 100, isRead = true } = req.body;
    const studentId = req.user.id;

    try {
        const chapter = await prisma.noteChapter.findUnique({
            where: { id: chapterId }
        });
        if (!chapter) {
            return res.status(404).json({ message: "Chapter not found" });
        }

        const parsedPercentage = Math.min(100, Math.max(0, parseInt(readPercentage, 10)));
        const markedRead = Boolean(isRead || parsedPercentage >= 100);

        const progress = await prisma.noteProgress.upsert({
            where: {
                studentId_chapterId: {
                    studentId,
                    chapterId
                }
            },
            update: {
                readPercentage: parsedPercentage,
                isRead: markedRead,
                completedAt: markedRead ? new Date() : null,
            },
            create: {
                studentId,
                chapterId,
                readPercentage: parsedPercentage,
                isRead: markedRead,
                completedAt: markedRead ? new Date() : null,
            }
        });

        res.json({
            message: "Reading progress updated",
            progress
        });
    } catch (err) {
        console.error("Error in updateChapterReadProgress:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── GET /api/short-notes/chapters/:chapterId/download ─────────────────────────
export const downloadChapterPdf = async (req, res) => {
    const { chapterId } = req.params;
    try {
        const chapter = await prisma.noteChapter.findUnique({
            where: { id: chapterId },
        select: {
            id: true,
            title: true,
            pdfUrl: true,
            isPremium: true,
            subjectId: true,
            gradeLevel: true,
        }
        });

        if (!chapter) {
            return res.status(404).json({ message: "Chapter note not found" });
        }

        if (chapter.isPremium) {
            const canReadPremiumNotes = await studentHasShortNotesAccess(
                req.user.id,
                chapter.subjectId,
                chapter.gradeLevel
            );
            if (!canReadPremiumNotes) {
                return res.status(403).json({
                    message: "Purchase the short-notes add-on to download this chapter.",
                    isShortNotesPurchaseRequired: true
                });
            }
        }

        if (chapter.pdfUrl) {
            return res.json({ downloadUrl: chapter.pdfUrl, filename: `${chapter.title}.pdf` });
        }

        return res.status(404).json({ message: "No PDF attached to this chapter." });
    } catch (err) {
        console.error("Error in downloadChapterPdf:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

// ── Content Manager CRUD ──────────────────────────────────────────────────────
export const createNoteChapter = async (req, res) => {
    const {
        subjectId,
        gradeLevel,
        stream,
        title,
        topicId,
        subtitle,
        description,
        order,
        pdfUrl,
        fileSize,
        content,
        learningObjectives,
        resources,
        isPremium
    } = req.body;

    try {
        const parsedGradeLevel = Number.parseInt(gradeLevel, 10);
        if (!subjectId || !Number.isInteger(parsedGradeLevel) || !title?.trim()) {
            return res.status(400).json({ message: "Subject, grade level, and title are required." });
        }

        const subject = await prisma.examSubject.findUnique({
            where: { id: subjectId },
            select: { gradeLevels: true, stream: true }
        });
        if (!subject) {
            return res.status(404).json({ message: "Subject not found." });
        }
        const subjectSupportsGrade = subject.gradeLevels.includes(parsedGradeLevel);
        if (!subjectSupportsGrade) {
            return res.status(400).json({ message: "This subject is not available for the selected grade." });
        }
        if (stream && !["NATURAL", "SOCIAL", "COMMON"].includes(stream)) {
            return res.status(400).json({ message: "Invalid academic stream." });
        }

        const effectiveStream = subject.stream === "COMMON"
            ? "COMMON"
            : (stream || subject.stream || null);

        let noteOrder = order;
        if (noteOrder === undefined || noteOrder === null) {
            const existing = await prisma.noteChapter.aggregate({
                where: { subjectId, gradeLevel: parsedGradeLevel },
                _max: { order: true }
            });
            noteOrder = (existing._max.order ?? -1) + 1;
        }

        const chapter = await prisma.noteChapter.create({
            data: {
                subjectId,
                gradeLevel: parsedGradeLevel,
                stream: effectiveStream,
                title: title.trim(),
                subtitle,
                description,
                order: noteOrder,
                pdfUrl,
                fileSize,
                content,
                learningObjectives: Array.isArray(learningObjectives) ? learningObjectives : [],
                resources: resources || [],
                isPremium: Boolean(isPremium)
            }
        });
        res.status(201).json(chapter);
    } catch (err) {
        console.error("Error in createNoteChapter:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const createShortNote = async (req, res) => {
    const { chapterId } = req.params;
    const {
        title,
        topicId,
        subtitle,
        description,
        content,
        pdfUrl,
        fileSize,
        learningObjectives,
        resources,
        isPremium
    } = req.body;

    if (!title?.trim()) {
        return res.status(400).json({ message: "A short-note title is required." });
    }
    if (typeof topicId !== "string" || !topicId.trim()) {
        return res.status(400).json({ message: "Select an aligned exam topic for this short note." });
    }
    if (!content?.trim() && !pdfUrl) {
        return res.status(400).json({ message: "Add note text or upload a PDF." });
    }

    try {
        const chapter = await prisma.noteChapter.findUnique({
            where: { id: chapterId },
            select: { id: true, subjectId: true, gradeLevel: true }
        });
        if (!chapter) {
            return res.status(404).json({ message: "Chapter not found." });
        }

        const topic = await prisma.examTopic.findFirst({
            where: {
                id: topicId,
                subjectId: chapter.subjectId,
                gradeLevel: chapter.gradeLevel,
            },
            select: { id: true },
        });
        if (!topic) {
            return res.status(400).json({
                message: "Choose a topic for this subject and grade.",
            });
        }

        const existing = await prisma.shortNote.aggregate({
            where: { chapterId },
            _max: { order: true }
        });

        const note = await prisma.shortNote.create({
            data: {
                chapterId,
                topicId,
                title: title.trim(),
                subtitle: subtitle?.trim() || null,
                description: description?.trim() || null,
                content: content?.trim() || null,
                pdfUrl: pdfUrl || null,
                fileSize: fileSize || null,
                order: (existing._max.order ?? -1) + 1,
                learningObjectives: Array.isArray(learningObjectives) ? learningObjectives : [],
                resources: resources || undefined,
                isPremium: Boolean(isPremium)
            }
        });
        res.status(201).json(note);
    } catch (err) {
        console.error("Error in createShortNote:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateNoteChapter = async (req, res) => {
    const { chapterId } = req.params;
    const { title, description, stream } = req.body;
    const trimmedTitle = typeof title === "string" ? title.trim() : undefined;

    if (title !== undefined && !trimmedTitle) {
        return res.status(400).json({ message: "Chapter title cannot be empty." });
    }
    if (stream && !["NATURAL", "SOCIAL", "COMMON"].includes(stream)) {
        return res.status(400).json({ message: "Invalid academic stream." });
    }

    try {
        const existing = await prisma.noteChapter.findUnique({ where: { id: chapterId } });
        if (!existing) {
            return res.status(404).json({ message: "Chapter not found." });
        }

        const updated = await prisma.noteChapter.update({
            where: { id: chapterId },
            data: {
                ...(trimmedTitle !== undefined && { title: trimmedTitle }),
                ...(description !== undefined && { description: description?.trim() || null }),
                ...(stream !== undefined && { stream: stream || null }),
            },
            include: {
                notes: {
                    orderBy: { order: "asc" },
                    include: { topic: { select: { id: true, name: true } } },
                },
            },
        });
        res.json(updated);
    } catch (err) {
        console.error("Error in updateNoteChapter:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const deleteNoteChapter = async (req, res) => {
    const { chapterId } = req.params;
    try {
        const existing = await prisma.noteChapter.findUnique({
            where: { id: chapterId },
            include: { notes: { select: { pdfUrl: true, content: true } } },
        });
        if (!existing) {
            return res.status(404).json({ message: "Chapter not found." });
        }

        const filesToDelete = [
            existing.pdfUrl,
            ...extractUploadUrlsFromText(existing.content),
            ...existing.notes.flatMap((n) => [n.pdfUrl, ...extractUploadUrlsFromText(n.content)]),
        ];

        await prisma.noteChapter.delete({ where: { id: chapterId } });
        await deleteLocalFiles(filesToDelete);

        res.json({ message: "Chapter deleted successfully." });
    } catch (err) {
        console.error("Error in deleteNoteChapter:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateShortNote = async (req, res) => {
    const { noteId } = req.params;
    const {
        title,
        topicId,
        subtitle,
        description,
        content,
        pdfUrl,
        fileSize,
        learningObjectives,
        isPremium,
    } = req.body;

    if (title !== undefined && !title?.trim()) {
        return res.status(400).json({ message: "A short-note title is required." });
    }

    try {
        const existing = await prisma.shortNote.findUnique({
            where: { id: noteId },
            include: { chapter: { select: { subjectId: true, gradeLevel: true } } },
        });
        if (!existing) {
            return res.status(404).json({ message: "Short note not found." });
        }

        if (topicId !== undefined) {
            if (typeof topicId !== "string" || !topicId.trim()) {
                return res.status(400).json({ message: "Select an aligned exam topic for this short note." });
            }
            const topic = await prisma.examTopic.findFirst({
                where: {
                    id: topicId,
                    subjectId: existing.chapter.subjectId,
                    gradeLevel: existing.chapter.gradeLevel,
                },
                select: { id: true },
            });
            if (!topic) {
                return res.status(400).json({
                    message: "Choose a topic for this subject and grade.",
                });
            }
        }

        const nextContent = content !== undefined ? (content?.trim() || null) : existing.content;
        const nextPdfUrl = pdfUrl !== undefined ? (pdfUrl || null) : existing.pdfUrl;
        if (!nextContent && !nextPdfUrl) {
            return res.status(400).json({ message: "Add note text or upload a PDF." });
        }

        const updated = await prisma.shortNote.update({
            where: { id: noteId },
            data: {
                ...(title !== undefined && { title: title.trim() }),
                ...(topicId !== undefined && { topicId }),
                ...(subtitle !== undefined && { subtitle: subtitle?.trim() || null }),
                ...(description !== undefined && { description: description?.trim() || null }),
                ...(content !== undefined && { content: nextContent }),
                ...(pdfUrl !== undefined && { pdfUrl: nextPdfUrl }),
                ...(fileSize !== undefined && { fileSize: fileSize || null }),
                ...(Array.isArray(learningObjectives) && { learningObjectives }),
                ...(isPremium !== undefined && { isPremium: Boolean(isPremium) }),
            },
            include: { topic: { select: { id: true, name: true } } },
        });

        const filesToDelete = [];
        if (existing.pdfUrl && updated.pdfUrl !== existing.pdfUrl) {
            filesToDelete.push(existing.pdfUrl);
        }
        if (content !== undefined) {
            const newInlineSet = new Set(extractUploadUrlsFromText(updated.content));
            for (const oldUrl of extractUploadUrlsFromText(existing.content)) {
                if (!newInlineSet.has(oldUrl)) filesToDelete.push(oldUrl);
            }
        }
        await deleteLocalFiles(filesToDelete);

        res.json(updated);
    } catch (err) {
        console.error("Error in updateShortNote:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const deleteShortNote = async (req, res) => {
    const { noteId } = req.params;
    try {
        const existing = await prisma.shortNote.findUnique({ where: { id: noteId } });
        if (!existing) {
            return res.status(404).json({ message: "Short note not found." });
        }

        const filesToDelete = [
            existing.pdfUrl,
            ...extractUploadUrlsFromText(existing.content),
        ];

        await prisma.shortNote.delete({ where: { id: noteId } });
        await deleteLocalFiles(filesToDelete);

        res.json({ message: "Short note deleted successfully." });
    } catch (err) {
        console.error("Error in deleteShortNote:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};
