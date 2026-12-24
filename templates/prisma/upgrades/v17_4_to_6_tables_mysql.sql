-- LingGo 4 表起步结构 -> v1.8 6 表生产结构安全升级指南与 SQL 脚本
-- 适用对象：早期使用 templates/prisma/linggo.prisma (4 表结构) 起盘、需要升级到多用户生产版（6 表 + 幂等防重）的老项目。
-- 请先备份数据库，并根据宿主真实列（如 siteId -> scopeId / userId -> ownerSub）调整回填表达式后分步执行！

-- 1. 升级 LingGoConversation：补充 scopeId / ownerSub / activeRunId 并对齐 utf8mb4_bin 排序规则
ALTER TABLE `LingGoConversation`
  ADD COLUMN `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '1',
  ADD COLUMN `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'legacy',
  ADD COLUMN `activeRunId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL;

-- 若旧表存在 siteId / userId 列，可按宿主真实列回填后去掉默认值：
-- UPDATE `LingGoConversation` SET `scopeId` = CAST(`siteId` AS CHAR), `ownerSub` = COALESCE(CAST(`userId` AS CHAR), 'legacy');
-- ALTER TABLE `LingGoConversation` ADD INDEX `idx_linggo_conv_scope_owner_page` (`scopeId`, `ownerSub`, `updatedAt`, `id`);

-- 2. 升级 LingGoMessage：补充 runId / thinking / metaJson
ALTER TABLE `LingGoMessage`
  ADD COLUMN `runId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  ADD COLUMN `thinking` MEDIUMTEXT NULL,
  ADD COLUMN `metaJson` LONGTEXT NULL,
  ADD INDEX `idx_linggo_msg_run_id` (`runId`);

-- 3. 升级 LingGoPendingAction：补充 scopeId / ownerSub / operationId / targetRef / targetVersion / metaJson
ALTER TABLE `LingGoPendingAction`
  ADD COLUMN `ownerSub` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT 'legacy',
  ADD COLUMN `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '1',
  ADD COLUMN `operationId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  ADD COLUMN `toolVersion` VARCHAR(64) NOT NULL DEFAULT '1',
  ADD COLUMN `targetRef` VARCHAR(255) NULL,
  ADD COLUMN `targetVersion` VARCHAR(128) NULL,
  ADD COLUMN `metaJson` LONGTEXT NULL;

UPDATE `LingGoPendingAction` pa
JOIN `LingGoConversation` c ON c.`id` = pa.`conversationId`
SET
  pa.`ownerSub` = c.`ownerSub`,
  pa.`scopeId` = c.`scopeId`,
  pa.`operationId` = COALESCE(pa.`operationId`, CONCAT('op_legacy_', pa.`id`))
WHERE pa.`operationId` IS NULL;

ALTER TABLE `LingGoPendingAction`
  MODIFY COLUMN `operationId` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  ADD INDEX `idx_linggo_pa_scope_owner_status` (`scopeId`, `ownerSub`, `status`),
  ADD INDEX `idx_linggo_pa_op_id` (`operationId`);

-- 4. 若原有 LingGoKvSetting / SystemSetting，迁移或新建 LingGoKvSetting
CREATE TABLE IF NOT EXISTS `LingGoKvSetting` (
  `scopeId` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `settingKey` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `value` LONGTEXT NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`scopeId`, `settingKey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. 新增 LingGoRun（标量用量统计列 + 幂等去重索引）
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
  `inputTokens` INT NOT NULL DEFAULT 0,
  `outputTokens` INT NOT NULL DEFAULT 0,
  `totalTokens` INT NOT NULL DEFAULT 0,
  `durationMs` INT NOT NULL DEFAULT 0,
  `steps` INT NOT NULL DEFAULT 0,
  `estimatedCostUsd` DECIMAL(12, 6) NULL,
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
  INDEX `idx_linggo_run_scope_started` (`scopeId`, `startedAt`),
  INDEX `idx_linggo_run_scope_owner_started` (`scopeId`, `ownerSub`, `startedAt`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. 新增 LingGoToolExecution（业务防重 STORED 生成列 activeBizOpKey）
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
