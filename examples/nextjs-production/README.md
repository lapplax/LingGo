# LingGo v1.7 仓内生产化验收样例（`examples/nextjs-production`）

用于独立验证 LingGo v1.7 多用户隔离、工作区规范化、Prisma + MySQL（兼容 5.7 / 8.0 / 8.4 / 9.x）六表模型及 R01–R09 生产接口。

- 测试身份入口仅在 `LINGGO_ENABLE_TEST_AUTH=1` 时启用，绝不随生产模板分发。
- 数据库连接仅读取 `LINGGO_TEST_DATABASE_URL`，禁止指向真实业务库。
