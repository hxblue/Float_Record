# 轻声台首阶段整合记录

当前工作分支为 `codex/integrate-voice-desk`，本轮仅在本地实现和验证，等待用户测试后再合并主干。

## 已接入的闭环

同一 Float Record 启动入口提供项目工作台。普通悬浮窗会议录音成功保存后，根据录音开始时的项目关联归档副本，分段调用百炼识别，再用现有任务稿配置的文字模型持续更新项目文档。工作台可新建项目、导入录音、补充原文、停止或继续处理、回听原录音、编辑初稿、查看版本和原话依据、导出文档。

录音、快捷键、输入框回填、文件页和 Codex 面板沿用原实现；新增页面复用现有 preload、窗口工厂和 IPC 路由，没有引入第二套录音器或应用启动入口。renderer 不引入网络访问。没有新增 npm 依赖，也没有复制模型、node_modules、dist、安装目录 EXE/DLL 或用户档案。

## 源码映射

原始来源为本机 `D:\software\WhisPrompt\voice-desk` 源码快照，版本 0.9.0。读取源码时该目录没有 Git 元数据，因此不声称保留其 Git 历史。

| 原轻声台模块                                  | 当前职责与位置                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `desktop/recording-import.cjs`                | `desktop/presales/archive.cjs`、`audio.cjs`、`cloud.cjs`、`jobs.cjs`：归档、PCM 分段、识别、继续处理 |
| `desktop/presales.cjs`                        | `desktop/presales/store.cjs`：项目、原文、录音状态、文档版本和原话校验                               |
| `desktop/presales-ai.cjs`                     | `desktop/presales/document.cjs`：原文依据、最近人工稿、资料类型和防止旧 AI 草稿自证的规则            |
| `src/Presales.vue`、`src/ProjectDocument.vue` | `renderer/presales*` 与 `desktop/presales-panel.cjs`：按 Float Record 现有页面方式重建首阶段工作台   |

这次按 Float Record 的文件上限、格式、sender 校验、单写者和资源释放约定拆分适配，并非将原项目目录整包放入仓库。原轻声台代码、运行文件和用户数据未改动。

## 通话中按文档提供提示

在已保存项目文档的前提下，可显式启用通话提示并更新录音关联。录音开始固定文档版本，复用同一混合音源分流 16 kHz PCM，使用现有百炼流式识别，把确认的近期谈话与文档节选交给文字模型生成简短追问。建议必须附可逐字核对的文档原句，显示在不抢焦点、鼠标穿透的浮层及项目工作台。

原轻声台的 `voice-guidance.cjs` 主要读取档案摘要、结构化需求及待确认项。新实现按用户确认的目标，改为直接依据已保存项目文档；保留确认句段触发、合并请求、节流及取消原则，音频链路复用 Float Record 的 `stream-asr.cjs`。代码位于 `desktop/guidance.cjs`、`desktop/presales/hint-engine.cjs` 与 `guidance-context.cjs`，独立展示由 `guidance-window.cjs` 和 `renderer/guidance*` 负责，PCM 分流由 `renderer/pcm-tap.js` 负责。

暂停和停止释放分流及网络请求，连接或模型失败不停止录音，不对用户自动发言，不实时改写文档。录后归档、转写和文档持续更新仍保留。未启用、无项目或 Codex/输入框口述均不打开这条提示链路。

## 后续能力

SenseVoice 本地短句识别、窗口切换、企业联网调研、结构化仓储需求提取与客户确认、客户材料接收、旧档案与加密密钥迁移尚未接入。项目文档已按资料类型区分客户沟通与内部讨论，但不代表已经实现结构化需求管理或客户确认流程。

## 验证边界

`npm run quality` 覆盖现有回归及项目归档、重试、取消迟到结果、并发导入、坏档案、文档版本与引用校验。`desktop:presales-smoke` 使用真实 Electron 和 Chromium 合成麦克风，操作工作台创建/关联项目，验证归档、转写、文档结果、窗口角色拒绝及原有录音/任务口述。

该 smoke 的云端和解码使用显式测试替身，不代表真实百炼或公司模型联调已通过。另用合成 48 kHz WAV 和真实本机 FFmpeg 验证了 WebM 编码及项目导入的 16 kHz PCM16 转换。真实设备、长录音压力、真实云端模型效果及 DSH/Voice 联调仍需单独验收。执行结果见 [测试日志](../TEST_LOG.md)，使用和配置见 [用户指南](USER_GUIDE.md#售前项目与录音文档闭环)。

`desktop:guidance-smoke` 使用 Chromium 合成麦克风、真实项目工作台和提示浮层，验证启用选项、固定文档版本、原句依据、提示渲染、暂停恢复、识别中断仍继续录音，以及结束保存。识别与模型由测试替身提供，不请求真实服务。单元及 renderer 回归另验证缓冲上限、晚到结果拒绝、提示不跨通话、同一混合流复用和 44.1/48 kHz 重采样。
