CREATE TABLE "CustomExamAttempt" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "gradeLevel" INTEGER,
    "topicId" TEXT,
    "year" INTEGER,
    "title" TEXT,
    "questionIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "status" "ExamAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "score" INTEGER NOT NULL DEFAULT 0,
    "maxScore" INTEGER NOT NULL DEFAULT 0,
    "correctAnswers" INTEGER NOT NULL DEFAULT 0,
    "incorrectAnswers" INTEGER NOT NULL DEFAULT 0,
    "accuracyPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "passingScore" INTEGER NOT NULL DEFAULT 50,
    "durationMinutes" INTEGER,
    "timeRemainingSeconds" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomExamAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomExamAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "selectedOptionId" TEXT,
    "textResponse" TEXT,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "CustomExamAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomExamAttempt_studentId_status_createdAt_idx"
    ON "CustomExamAttempt"("studentId", "status", "createdAt");

CREATE INDEX "CustomExamAttempt_studentId_subjectId_idx"
    ON "CustomExamAttempt"("studentId", "subjectId");

CREATE UNIQUE INDEX "CustomExamAnswer_attemptId_questionId_key"
    ON "CustomExamAnswer"("attemptId", "questionId");

ALTER TABLE "CustomExamAttempt"
    ADD CONSTRAINT "CustomExamAttempt_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomExamAttempt"
    ADD CONSTRAINT "CustomExamAttempt_subjectId_fkey"
    FOREIGN KEY ("subjectId") REFERENCES "ExamSubject"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomExamAttempt"
    ADD CONSTRAINT "CustomExamAttempt_topicId_fkey"
    FOREIGN KEY ("topicId") REFERENCES "ExamTopic"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomExamAnswer"
    ADD CONSTRAINT "CustomExamAnswer_attemptId_fkey"
    FOREIGN KEY ("attemptId") REFERENCES "CustomExamAttempt"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomExamAnswer"
    ADD CONSTRAINT "CustomExamAnswer_questionId_fkey"
    FOREIGN KEY ("questionId") REFERENCES "ExamQuestion"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomExamAnswer"
    ADD CONSTRAINT "CustomExamAnswer_selectedOptionId_fkey"
    FOREIGN KEY ("selectedOptionId") REFERENCES "ExamQuestionOption"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
