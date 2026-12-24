-- LingGo v1.8 增量升级迁移：扩展 thinking / metaJson 透传列，以及 LingGoRun 标量用量统计列与复合索引
ALTER TABLE `LingGoMessage`
  ADD COLUMN `thinking` MEDIUMTEXT NULL,
  ADD COLUMN `metaJson` LONGTEXT NULL;

ALTER TABLE `LingGoPendingAction`
  ADD COLUMN `metaJson` LONGTEXT NULL;

ALTER TABLE `LingGoRun`
  ADD COLUMN `inputTokens` INT NOT NULL DEFAULT 0,
  ADD COLUMN `outputTokens` INT NOT NULL DEFAULT 0,
  ADD COLUMN `totalTokens` INT NOT NULL DEFAULT 0,
  ADD COLUMN `durationMs` INT NOT NULL DEFAULT 0,
  ADD COLUMN `steps` INT NOT NULL DEFAULT 0,
  ADD COLUMN `estimatedCostUsd` DECIMAL(12, 6) NULL,
  ADD INDEX `idx_linggo_run_scope_owner_started` (`scopeId`, `ownerSub`, `startedAt`, `id`);

UPDATE `LingGoRun`
SET
  `inputTokens` = COALESCE(CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.inputTokens')), 'null') AS UNSIGNED), 0),
  `outputTokens` = COALESCE(CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.outputTokens')), 'null') AS UNSIGNED), 0),
  `totalTokens` = COALESCE(CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.totalTokens')), 'null') AS UNSIGNED), 0),
  `durationMs` = COALESCE(CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.durationMs')), 'null') AS UNSIGNED), 0),
  `steps` = COALESCE(CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.steps')), 'null') AS UNSIGNED), 0),
  `estimatedCostUsd` = CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`usageJson`, '$.estimatedCostUsd')), 'null') AS DECIMAL(12, 6))
WHERE `usageJson` IS NOT NULL;
