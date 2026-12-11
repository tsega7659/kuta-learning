CREATE TYPE "PurchaseScope" AS ENUM ('EXAM', 'MULTI_EXAM', 'SUBJECT', 'YEAR', 'ALL_SUBJECTS');

ALTER TABLE "ExamPricingRule"
    ADD COLUMN "shortNotesAccess" "ExamAccessType" NOT NULL DEFAULT 'FREE',
    ADD COLUMN "subjectExamsPrice" DOUBLE PRECISION,
    ADD COLUMN "yearExamsPrice" DOUBLE PRECISION,
    ADD COLUMN "allSubjectsExamPrice" DOUBLE PRECISION,
    ADD COLUMN "allShortNotesPrice" DOUBLE PRECISION;

UPDATE "ExamPricingRule"
    SET "shortNotesAccess" = 'PAID'
    WHERE "isActive" = true AND "shortNotesPrice" IS NOT NULL AND "shortNotesPrice" > 0;

ALTER TABLE "StudentExamPurchase"
    ALTER COLUMN "examId" DROP NOT NULL,
    ADD COLUMN "scopeLevel" "PurchaseScope" NOT NULL DEFAULT 'EXAM',
    ADD COLUMN "subjectId" TEXT,
    ADD COLUMN "gradeLevel" INTEGER,
    ADD COLUMN "year" INTEGER,
    ADD COLUMN "examIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "subjectIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "allSubjects" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "includesExams" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "StudentExamPurchase_studentId_status_scopeLevel_gradeLevel_idx"
    ON "StudentExamPurchase"("studentId", "status", "scopeLevel", "gradeLevel");

ALTER TABLE "StudentExamPurchase"
    ADD CONSTRAINT "StudentExamPurchase_subjectId_fkey"
    FOREIGN KEY ("subjectId") REFERENCES "ExamSubject"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
