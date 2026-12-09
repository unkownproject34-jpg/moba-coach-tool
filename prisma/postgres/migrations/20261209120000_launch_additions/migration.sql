-- CreateTable
CREATE TABLE "AggregateMatch" (
    "id" TEXT NOT NULL,
    "gameId" TEXT NOT NULL DEFAULT 'lol',
    "externalId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "queueId" INTEGER NOT NULL,
    "patch" TEXT NOT NULL,
    "gameVersion" TEXT NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "winnerSide" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "hasTimeline" BOOLEAN NOT NULL DEFAULT false,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AggregateMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AggregateParticipant" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "side" INTEGER NOT NULL,
    "role" TEXT,
    "characterKey" TEXT NOT NULL,
    "win" BOOLEAN NOT NULL,
    "kills" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,
    "assists" INTEGER NOT NULL,
    "cs" INTEGER NOT NULL,
    "goldEarned" INTEGER NOT NULL,
    "damageToChampions" INTEGER NOT NULL,

    CONSTRAINT "AggregateParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AggregateEvent" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "timestampMs" INTEGER NOT NULL,
    "side" INTEGER NOT NULL,

    CONSTRAINT "AggregateEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AggregateFrame" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "minute" INTEGER NOT NULL,
    "side" INTEGER NOT NULL,
    "gold" INTEGER NOT NULL,

    CONSTRAINT "AggregateFrame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AggregateQueue" (
    "matchId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AggregateQueue_pkey" PRIMARY KEY ("matchId")
);

-- CreateTable
CREATE TABLE "AggregateCollector" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "dayKey" TEXT NOT NULL DEFAULT '',
    "requestsToday" INTEGER NOT NULL DEFAULT 0,
    "cursorJson" TEXT NOT NULL DEFAULT '{}',
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AggregateCollector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrimResult" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "savedCompId" TEXT NOT NULL,
    "playedAt" TIMESTAMP(3) NOT NULL,
    "opponent" TEXT NOT NULL,
    "won" BOOLEAN NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScrimResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InviteCode" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByUserId" TEXT,
    "note" TEXT,

    CONSTRAINT "InviteCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AggregateMatch_externalId_key" ON "AggregateMatch"("externalId");

-- CreateIndex
CREATE INDEX "AggregateMatch_platform_patch_idx" ON "AggregateMatch"("platform", "patch");

-- CreateIndex
CREATE INDEX "AggregateMatch_patch_idx" ON "AggregateMatch"("patch");

-- CreateIndex
CREATE INDEX "AggregateParticipant_matchId_idx" ON "AggregateParticipant"("matchId");

-- CreateIndex
CREATE INDEX "AggregateParticipant_characterKey_idx" ON "AggregateParticipant"("characterKey");

-- CreateIndex
CREATE INDEX "AggregateEvent_matchId_idx" ON "AggregateEvent"("matchId");

-- CreateIndex
CREATE UNIQUE INDEX "AggregateFrame_matchId_minute_side_key" ON "AggregateFrame"("matchId", "minute", "side");

-- CreateIndex
CREATE INDEX "AggregateQueue_platform_addedAt_idx" ON "AggregateQueue"("platform", "addedAt");

-- CreateIndex
CREATE INDEX "ScrimResult_teamId_savedCompId_idx" ON "ScrimResult"("teamId", "savedCompId");

-- CreateIndex
CREATE UNIQUE INDEX "InviteCode_codeHash_key" ON "InviteCode"("codeHash");

-- CreateIndex
CREATE INDEX "InviteCode_expiresAt_idx" ON "InviteCode"("expiresAt");

-- AddForeignKey
ALTER TABLE "AggregateParticipant" ADD CONSTRAINT "AggregateParticipant_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "AggregateMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AggregateEvent" ADD CONSTRAINT "AggregateEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "AggregateMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AggregateFrame" ADD CONSTRAINT "AggregateFrame_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "AggregateMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrimResult" ADD CONSTRAINT "ScrimResult_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrimResult" ADD CONSTRAINT "ScrimResult_savedCompId_fkey" FOREIGN KEY ("savedCompId") REFERENCES "SavedComp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

