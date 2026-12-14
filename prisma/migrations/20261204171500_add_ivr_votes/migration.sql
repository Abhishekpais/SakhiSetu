-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "ivrNoVotes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ivrYesVotes" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "IvrVote" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "callerPhone" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IvrVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IvrVote_orderId_callerPhone_key" ON "IvrVote"("orderId", "callerPhone");

-- AddForeignKey
ALTER TABLE "IvrVote" ADD CONSTRAINT "IvrVote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
