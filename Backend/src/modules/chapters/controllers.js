import { prisma } from "../../prisma.js";
import { deleteLocalFile, deleteLocalFiles } from "../../services/localStorageService.js";

export const getChapters = async (req, res) => {
    try {
        const chapters = await prisma.chapter.findMany({
            where: { courseId: req.params.courseId },
            orderBy: { order: "asc" },
            include: { topics: { orderBy: { order: "asc" } } }
        });
        res.json(chapters);
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};

export const createChapter = async (req, res) => {
    let { title, description, coverImage, order } = req.body;
    try {
        const courseId = req.params.courseId;

        let finalOrder = parseInt(order);
        if (isNaN(finalOrder) || finalOrder <= 0) {
            const last = await prisma.chapter.findFirst({ where: { courseId }, orderBy: { order: "desc" } });
            finalOrder = last ? last.order + 1 : 1;
        } else {
            const existing = await prisma.chapter.findUnique({ where: { courseId_order: { courseId, order: finalOrder } } });
            if (existing) {
                const last = await prisma.chapter.findFirst({ where: { courseId }, orderBy: { order: "desc" } });
                finalOrder = last ? last.order + 1 : 1;
            }
        }

        const chapter = await prisma.chapter.create({
            data: { title, description, coverImage, order: finalOrder, courseId },
        });
        res.status(201).json(chapter);
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};

export const updateChapter = async (req, res) => {
    const { title, description, coverImage, order } = req.body;
    try {
        const existing = await prisma.chapter.findUnique({ where: { id: req.params.id }, select: { coverImage: true } });
        const updateData = { title, description };
        if (coverImage !== undefined) updateData.coverImage = coverImage;
        const finalOrder = parseInt(order);
        if (!isNaN(finalOrder)) updateData.order = finalOrder;

        const chapter = await prisma.chapter.update({
            where: { id: req.params.id },
            data: updateData,
        });
        if (existing?.coverImage && coverImage !== undefined && existing.coverImage !== coverImage) {
            await deleteLocalFile(existing.coverImage);
        }
        res.json(chapter);
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};

export const deleteChapter = async (req, res) => {
    try {
        const existing = await prisma.chapter.findUnique({
            where: { id: req.params.id },
            select: {
                coverImage: true,
                topics: {
                    select: {
                        coverImage: true,
                        lessons: {
                            select: {
                                coverImage: true,
                                contents: { select: { content: true, type: true } }
                            }
                        }
                    }
                }
            }
        });
        await prisma.chapter.delete({ where: { id: req.params.id } });
        if (existing) {
            const urls = [existing.coverImage];
            for (const tp of existing.topics || []) {
                urls.push(tp.coverImage);
                for (const ls of tp.lessons || []) {
                    urls.push(ls.coverImage);
                    for (const c of ls.contents || []) {
                        if (c.type !== "TEXT") urls.push(c.content);
                    }
                }
            }
            await deleteLocalFiles(urls);
        }
        res.json({ message: "Chapter deleted successfully" });
    } catch (err) {
        res.status(500).json({ message: "Server error" });
    }
};
