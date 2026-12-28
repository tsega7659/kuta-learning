CREATE TYPE "PaymentMethod" AS ENUM ('CHAPA', 'SCREENSHOT');

ALTER TABLE "StudentExamPurchase"
    ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CHAPA',
    ADD COLUMN "paymentScreenshotUrl" TEXT,
    ADD COLUMN "paymentReference" TEXT,
    ADD COLUMN "paymentNotes" TEXT,
    ADD COLUMN "rejectionReason" TEXT,
    ADD COLUMN "reviewedById" TEXT,
    ADD COLUMN "reviewedAt" TIMESTAMP(3);
