# Float Record 贡献约定

本项目采用“行为变更、结构重构、机械格式化分开提交和验证”的维护方式。详细规则见
[工程标准](docs/ENGINEERING_STANDARDS.md)，当前例外与拆分顺序见
[技术债清单](docs/TECH_DEBT.md)。

## 开始修改前

1. 先确认改动属于 renderer、Electron main、文件存储、外部交接或测试中的哪个边界。
2. 行为变更先写可观察结果和失败路径；状态或 IPC 变更先更新契约。
3. 不在功能修复中顺带重排无关文件。机械格式化应独立进行。
4. 不删除或改写 `PRD_MODULE.md` 中的人工验收标记。

## 必须执行的检查

```powershell
npm run quality
```

`quality` 依次执行仓库标准门禁、Prettier、ESLint、语法检查和单元测试。涉及原生窗口、
录音、单实例或 DSH outbox 时，还要运行对应 smoke：

```powershell
npm run desktop:smoke
npm run desktop:audio-smoke
npm run desktop:instance-smoke
npm run desktop:handoff-smoke
```

合成音源和临时目录是自动验证默认值；测试不得自动开启真实麦克风。

## 完成定义

- 正常路径、失败路径和恢复路径都有对应验证。
- 用户可见行为更新 `README.md` 或 `docs/USER_GUIDE.md`。
- 内部契约更新 `docs/EMBEDDING.md`；DSH 文件协议更新 `docs/DSH_HANDOFF.md`。
- 追加 `CHANGELOG.md` 和 `TEST_LOG.md`，区分代码完成、自动测试和真实设备/宿主联调。
- 新增例外必须写入 `docs/TECH_DEBT.md`，说明所有者、移除条件和验证方式。
