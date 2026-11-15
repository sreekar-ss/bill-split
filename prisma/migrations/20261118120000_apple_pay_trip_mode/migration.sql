-- Apple Pay capture while on a trip: a personal token per person, trip mode per group membership,
-- and the purchases waiting to be split. Additive only.

-- AlterTable
ALTER TABLE "GroupMember" ADD COLUMN     "tripModeUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "chargeTokenCreatedAt" TIMESTAMP(3),
ADD COLUMN     "chargeTokenHash" TEXT,
ADD COLUMN     "chargeTokenVersion" INTEGER;

-- CreateTable
CREATE TABLE "Charge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "amountCents" INTEGER,
    "currency" TEXT,
    "amountText" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "card" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Charge_userId_createdAt_idx" ON "Charge"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Charge_groupId_idx" ON "Charge"("groupId");

-- CreateIndex
CREATE INDEX "Charge_createdAt_idx" ON "Charge"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_chargeTokenHash_key" ON "User"("chargeTokenHash");

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
