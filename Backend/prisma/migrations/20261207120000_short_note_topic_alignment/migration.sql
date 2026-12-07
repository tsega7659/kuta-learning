ALTER TABLE "ShortNote"
    ADD COLUMN "topicId" TEXT;

CREATE INDEX "ShortNote_topicId_idx" ON "ShortNote"("topicId");

ALTER TABLE "ShortNote"
    ADD CONSTRAINT "ShortNote_topicId_fkey"
    FOREIGN KEY ("topicId") REFERENCES "ExamTopic"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
