import { prisma } from "../../prisma.js";
import { deleteLocalFile } from "../../services/localStorageService.js";

export const getLessonContents = async (req, res) => {
    try {
        const contents = await prisma.lessonContent.findMany({
            where: { lessonId: req.params.lessonId },
            orderBy: { order: "asc" }
        });
        res.json(contents);
    } catch (err) {
        console.error("GET LESSON CONTENTS ERROR:", err);
        res.status(500).json({ message: "Server error" });
    }
};

export const addLessonContent = async (req, res) => {
    let { type, content, description, order } = req.body;
    try {
        const lessonId = req.params.lessonId;

        let finalOrder = parseInt(order);
        if (isNaN(finalOrder) || finalOrder <= 0) {
            const last = await prisma.lessonContent.findFirst({ where: { lessonId }, orderBy: { order: "desc" } });
            finalOrder = last ? last.order + 1 : 1;
        } else {
            const existing = await prisma.lessonContent.findFirst({ where: { lessonId, order: finalOrder } });
            if (existing) {
                const last = await prisma.lessonContent.findFirst({ where: { lessonId }, orderBy: { order: "desc" } });
                finalOrder = last ? last.order + 1 : 1;
            }
        }

        const lessonContent = await prisma.lessonContent.create({
            data: { type, content, description, order: finalOrder, lessonId },
        });
        res.status(201).json(lessonContent);
    } catch (err) {
        console.error("DEBUG ADD LESSON CONTENT ERROR:", err);
        res.status(500).json({ message: "Server error", detail: err.message });
    }
};

export const updateLessonContent = async (req, res) => {
    const { type, content, description, order } = req.body;
    try {
        const existing = await prisma.lessonContent.findUnique({ where: { id: req.params.id }, select: { content: true, type: true } });
        const lessonContent = await prisma.lessonContent.update({
            where: { id: req.params.id },
            data: { type, content, description, order: parseInt(order) },
        });
        if (existing && existing.type !== "TEXT" && existing.content && content !== undefined && existing.content !== content) {
            await deleteLocalFile(existing.content);
        }
        res.json(lessonContent);
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};

export const deleteLessonContent = async (req, res) => {
    try {
        const existing = await prisma.lessonContent.findUnique({ where: { id: req.params.id }, select: { content: true, type: true } });
        await prisma.lessonContent.delete({ where: { id: req.params.id } });
        if (existing && existing.type !== "TEXT" && existing.content) {
            await deleteLocalFile(existing.content);
        }
        res.json({ message: "Lesson content deleted successfully" });
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};
