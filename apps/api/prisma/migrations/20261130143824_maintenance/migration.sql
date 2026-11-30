-- CreateTable
CREATE TABLE "MaintenanceContract" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "periodStart" DATETIME NOT NULL,
    "periodEnd" DATETIME NOT NULL,
    "bundledMinutes" INTEGER NOT NULL DEFAULT 0,
    "overageRateMinor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "renewalNoticeDays" INTEGER NOT NULL DEFAULT 30,
    "autoRenew" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "MaintenanceContract_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MaintenanceCheck" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OTHER',
    "label" TEXT NOT NULL,
    "notes" TEXT,
    "dueAt" DATETIME NOT NULL,
    "intervalDays" INTEGER,
    "lastCompletedAt" DATETIME,
    "lastCompletedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    CONSTRAINT "MaintenanceCheck_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "MaintenanceContract_projectId_idx" ON "MaintenanceContract"("projectId");

-- CreateIndex
CREATE INDEX "MaintenanceContract_periodEnd_idx" ON "MaintenanceContract"("periodEnd");

-- CreateIndex
CREATE INDEX "MaintenanceContract_deletedAt_idx" ON "MaintenanceContract"("deletedAt");

-- CreateIndex
CREATE INDEX "MaintenanceCheck_projectId_idx" ON "MaintenanceCheck"("projectId");

-- CreateIndex
CREATE INDEX "MaintenanceCheck_dueAt_idx" ON "MaintenanceCheck"("dueAt");

-- CreateIndex
CREATE INDEX "MaintenanceCheck_deletedAt_idx" ON "MaintenanceCheck"("deletedAt");
