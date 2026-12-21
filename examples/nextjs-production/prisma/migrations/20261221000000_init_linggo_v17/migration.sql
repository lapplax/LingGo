-- LingGo v1.7 生产版 6 表 MySQL 迁移脚本
-- 兼容目标：MySQL 5.7.8+、8.0、8.4、9.x（InnoDB / utf8mb4）
-- 设计要点：
--   1. 所有身份、工作区与去重字段显式声明 COLLATE utf8mb4_bin（全版本原生支持，严格区分大小写与前导零）
--   2. 所有联合唯一索引单列 <= VARCHAR(128)，总键长 <= 1280 字节，兼容老版本 InnoDB 索引上限
--   3. LingGoToolExecution 使用 STORED 生成列 activeBizOpKey（显式 COLLATE utf8mb4_bin）+ 联合唯一索引，
--      仅对 running / succeeded / interrupted 防重，明确 failed 后为 NULL 允许重试
--   4. LingGoRun 与 LingGoToolExecution 的 conversationId 仅建普通索引、不建外键，确保删对话不级联丢审计

CREATE TABLE IF NOT EXISTS `LingGoConversation` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `title` VARCHAR(191) NOT NULL DEFAULT '新对话',
  `lastPath` VARCHAR(255) NOT NULL DEFAULT '/',
  `activeRunId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_linggo_conv_scope_owner_page` (`scopeId`, `ownerSub`, `updatedAt`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `LingGoMessage` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `conversationId` INT NOT NULL,
  `runId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `role` VARCHAR(16) NOT NULL,
  `content` LONGTEXT NOT NULL,
  `callId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `functionCallsJson` LONGTEXT NULL,
  `toolEventsJson` LONGTEXT NULL,
  `attachmentsJson` LONGTEXT NULL,
  `runStatsJson` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_linggo_msg_conv_id` (`conversationId`, `id`),
  INDEX `idx_linggo_msg_run_id` (`runId`),
  CONSTRAINT `fk_linggo_msg_conv`
    FOREIGN KEY (`conversationId`) REFERENCES `LingGoConversation`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `LingGoPendingAction` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `conversationId` INT NOT NULL,
  `messageId` INT NOT NULL,
  `callId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `operationId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `toolName` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `toolVersion` VARCHAR(64) NOT NULL DEFAULT '1',
  `targetRef` VARCHAR(255) NULL,
  `targetVersion` VARCHAR(128) NULL,
  `toolTitle` VARCHAR(191) NOT NULL,
  `argsJson` LONGTEXT NOT NULL,
  `previewJson` LONGTEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  `resultSummary` TEXT NULL,
  `errorMessage` TEXT NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_linggo_pa_msg_call` (`messageId`, `callId`),
  INDEX `idx_linggo_pa_conv_status` (`conversationId`, `status`),
  INDEX `idx_linggo_pa_scope_owner_status` (`scopeId`, `ownerSub`, `status`),
  INDEX `idx_linggo_pa_op_id` (`operationId`),
  CONSTRAINT `fk_linggo_pa_conv`
    FOREIGN KEY (`conversationId`) REFERENCES `LingGoConversation`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_linggo_pa_msg`
    FOREIGN KEY (`messageId`) REFERENCES `LingGoMessage`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `LingGoKvSetting` (
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `settingKey` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `value` LONGTEXT NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`scopeId`, `settingKey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `LingGoRun` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `runId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `clientRequestId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `conversationId` INT NOT NULL,
  `requestFingerprint` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `model` VARCHAR(128) NULL,
  `usageJson` TEXT NULL,
  `pricingSnapshotJson` TEXT NULL,
  `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `finishedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_linggo_run_run_id` (`runId`),
  UNIQUE INDEX `uq_linggo_run_owner_scope_req` (`ownerSub`, `scopeId`, `clientRequestId`),
  INDEX `idx_linggo_run_conv_id` (`conversationId`, `id`),
  INDEX `idx_linggo_run_scope_started` (`scopeId`, `startedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `LingGoToolExecution` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `operationId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `runId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `toolCallId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `conversationId` INT NOT NULL,
  `toolName` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `targetRef` VARCHAR(255) NULL,
  `bizOpKey` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `activeBizOpKey` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (CASE WHEN `status` = 'failed' THEN NULL ELSE `bizOpKey` END) STORED,
  `receiptId` VARCHAR(128) NULL,
  `sanitizedError` TEXT NULL,
  `requestId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_linggo_tool_exec_op_id` (`operationId`),
  UNIQUE INDEX `uq_linggo_tool_exec_bizop` (`scopeId`, `toolName`, `activeBizOpKey`),
  INDEX `idx_linggo_tool_exec_conv_id` (`conversationId`, `id`),
  INDEX `idx_linggo_tool_exec_scope_owner` (`scopeId`, `ownerSub`, `createdAt`),
  INDEX `idx_linggo_tool_exec_status` (`status`, `updatedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `HostMemo` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `body` TEXT NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `deletedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_host_memo_scope_owner` (`scopeId`, `ownerSub`, `deletedAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
