ALTER TABLE "StudentExamPurchase"
    ADD COLUMN "chapaTxRef" TEXT,
    ADD COLUMN "chapaCheckoutUrl" TEXT,
    ADD COLUMN "chapaReference" TEXT;

CREATE UNIQUE INDEX "StudentExamPurchase_chapaTxRef_key"
    ON "StudentExamPurchase"("chapaTxRef");
