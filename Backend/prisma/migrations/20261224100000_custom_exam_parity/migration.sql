ALTER TABLE "CustomExamAttempt"
    ADD COLUMN "lastResumedAt" TIMESTAMP(3);

ALTER TABLE "CustomExamAnswer"
    ADD COLUMN "isFlagged" BOOLEAN NOT NULL DEFAULT false;
