import { prisma } from "../../prisma.js";

// ── POST /api/student/redeem-key ──────────────────────────────────────────────
export const redeemActivationKey = async (req, res) => {
    try {
        const studentId = req.user?.id;
        const rawCode = req.body?.code;

        if (!rawCode || typeof rawCode !== "string" || !rawCode.trim()) {
            return res.status(400).json({ message: "Activation key code is required" });
        }

        const code = rawCode.trim().toUpperCase();

        const result = await prisma.$transaction(async (tx) => {
            const key = await tx.activationKey.findUnique({
                where: { code },
                include: {
                    batch: {
                        include: {
                            school: { select: { id: true, name: true, status: true } },
                            subject: { select: { id: true, name: true, code: true } },
                        },
                    },
                },
            });

            if (!key) {
                return { errorStatus: 404, errorMessage: "Invalid activation key code" };
            }
            if (key.status === "REVOKED") {
                return { errorStatus: 400, errorMessage: "This activation key has been revoked" };
            }
            if (key.status === "REDEEMED") {
                return { errorStatus: 409, errorMessage: "This activation key has already been redeemed" };
            }
            if (key.batch.school.status !== "ACTIVE") {
                return {
                    errorStatus: 403,
                    errorMessage: "The issuing institution's license is currently inactive",
                };
            }

            const now = new Date();
            const updatedKey = await tx.activationKey.update({
                where: { id: key.id },
                data: {
                    status: "REDEEMED",
                    redeemedByUserId: studentId,
                    redeemedAt: now,
                },
            });

            const access = await tx.studentExamAccess.create({
                data: {
                    studentId,
                    gradeLevel: key.batch.gradeLevel,
                    subjectId: key.batch.subjectId,
                    startYear: key.batch.startYear,
                    endYear: key.batch.endYear,
                    source: "ACTIVATION_KEY",
                    activationKeyId: key.id,
                    expiresAt: null,
                },
                include: {
                    subject: { select: { id: true, name: true, code: true } },
                },
            });

            return { updatedKey, access, school: key.batch.school };
        });

        if (result.errorStatus) {
            return res.status(result.errorStatus).json({ message: result.errorMessage });
        }

        res.json({
            message: `Access unlocked for Grade ${result.access.gradeLevel} ${result.access.subject.name} (${result.access.startYear}–${result.access.endYear})`,
            access: result.access,
            school: result.school,
            redeemedAt: result.updatedKey.redeemedAt,
        });
    } catch (err) {
        console.error("Redeem activation key error:", err);
        res.status(500).json({ message: "Failed to redeem activation key" });
    }
};
