ALTER TYPE "ExamAccessType" ADD VALUE 'PREVIEW';

CREATE TYPE "ExamPurchaseStatus" AS ENUM ('PENDING', 'PAID', 'CANCELLED');

ALTER TABLE "ExamPricingRule"
    DROP COLUMN "monthlyPrice",
    DROP COLUMN "quarterlyPrice",
    DROP COLUMN "annualPrice",
    DROP COLUMN "perSubjectPrice",
    ADD COLUMN "shortNotesPrice" DOUBLE PRECISION;

ALTER TABLE "SchoolLicenseBatch"
    ALTER COLUMN "subjectId" DROP NOT NULL,
    ADD COLUMN "allSubjects" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "includeShortNotes" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "StudentExamAccess"
    ADD COLUMN "includeShortNotes" BOOLEAN NOT NULL DEFAULT false;

DROP INDEX IF EXISTS "StudentExamAccess_activationKeyId_key";

ALTER TABLE "NationalExamAttempt"
    ADD COLUMN "questionLimit" INTEGER;

CREATE TABLE "StudentExamPurchase" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "includesShortNotes" BOOLEAN NOT NULL DEFAULT false,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" "ExamPurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentExamPurchase_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StudentExamPurchase_studentId_examId_status_idx"
    ON "StudentExamPurchase"("studentId", "examId", "status");

ALTER TABLE "StudentExamPurchase"
    ADD CONSTRAINT "StudentExamPurchase_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StudentExamPurchase"
    ADD CONSTRAINT "StudentExamPurchase_examId_fkey"
    FOREIGN KEY ("examId") REFERENCES "NationalExam"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
