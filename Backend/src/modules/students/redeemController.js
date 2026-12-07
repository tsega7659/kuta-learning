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

            const subjects = key.batch.allSubjects
                ? await tx.examSubject.findMany({
                      where: { gradeLevels: { has: key.batch.gradeLevel } },
                      select: { id: true, name: true, code: true },
                  })
                : key.batch.subject
                  ? [key.batch.subject]
                  : [];

            if (subjects.length === 0) {
                return {
                    errorStatus: 409,
                    errorMessage: "This activation key has no subjects assigned",
                };
            }

            const now = new Date();
            const expiresAt = new Date(now);
            expiresAt.setFullYear(expiresAt.getFullYear() + 1);
            const redemption = await tx.activationKey.updateMany({
                where: { id: key.id, status: "UNUSED" },
                data: {
                    status: "REDEEMED",
                    redeemedByUserId: studentId,
                    redeemedAt: now,
                },
            });

            if (redemption.count !== 1) {
                return {
                    errorStatus: 409,
                    errorMessage: "This activation key has already been redeemed",
                };
            }

            const accessRows = subjects.map((subject) => ({
                studentId,
                gradeLevel: key.batch.gradeLevel,
                subjectId: subject.id,
                startYear: key.batch.startYear,
                endYear: key.batch.endYear,
                includeShortNotes: key.batch.includeShortNotes,
                source: "ACTIVATION_KEY",
                activationKeyId: key.id,
                expiresAt,
            }));
            await tx.studentExamAccess.createMany({ data: accessRows });

            return {
                updatedKey: { redeemedAt: now },
                accesses: accessRows.map((access, index) => ({
                    ...access,
                    subject: subjects[index],
                })),
                school: key.batch.school,
            };
        });

        if (result.errorStatus) {
            return res.status(result.errorStatus).json({ message: result.errorMessage });
        }

        const firstAccess = result.accesses[0];
        res.json({
            message: `Access unlocked for Grade ${firstAccess.gradeLevel} ${
                result.accesses.length > 1
                    ? `${result.accesses.length} subjects`
                    : firstAccess.subject.name
            } (${firstAccess.startYear}–${firstAccess.endYear})`,
            accesses: result.accesses,
            access: firstAccess,
            school: result.school,
            redeemedAt: result.updatedKey.redeemedAt,
        });
    } catch (err) {
        console.error("Redeem activation key error:", err);
        res.status(500).json({ message: "Failed to redeem activation key" });
    }
};
