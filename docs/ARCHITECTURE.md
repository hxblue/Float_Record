# Float Record 架构图

两张图对应 2026-12-04 整合至 `main` 的已实现能力，原工作分支为 `codex/integrate-voice-desk`。
白底、深色标题、浅色分层卡片和箭头的视觉组织参考
[interview-agent](https://github.com/30bef100w/interview-agent) 的系统架构图及流程图；
图中模块、文字和连线依据本仓库重新绘制。

## 整体架构

![Float Record 整体架构](architecture/float-record-overview.svg)

[PNG 图片](architecture/float-record-overview.png) ·
[可编辑 SVG](architecture/float-record-overview.svg)

悬浮窗、口述、任务面板和售前项目共用一个 Electron 应用。页面通过受限 preload 与
IPC 使用 main 的本机能力，main 持有网络服务与密钥。录音文件、项目档案、文档历史、
偏好和草稿在本地保存。原生 JavaScript 页面沿用 Float Record 工程，未引入第二套 Vue 应用。

| 图中边界                     | 当前代码入口                                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 悬浮窗与音频采集             | [app.js](../app.js)、[采集控制](../renderer/capture-controller.js)、[PCM 分流](../renderer/pcm-tap.js)                                                    |
| 桌面组装、窗口与进程生命周期 | [main.cjs](../desktop/main.cjs)、[窗口传输](../desktop/window-transport.cjs)                                                                              |
| 受信任页面与 IPC             | [preload](../desktop/preload.cjs)、[IPC 路由](../desktop/ipc-router.cjs)、[共享契约](../shared/contracts.js)                                              |
| 录音、口述、输入回填与任务   | [录音存储](../desktop/file-store.cjs)、[口述](../desktop/dictation.cjs)、[输入回填](../desktop/attached-input.cjs)、[任务面板](../desktop/task-panel.cjs) |
| 售前项目与本地档案           | [项目入口](../desktop/presales-panel.cjs)、[处理任务](../desktop/presales/jobs.cjs)、[项目存储](../desktop/presales/store.cjs)                            |
| 服务与加密配置               | [服务入口](../desktop/service-settings.cjs)、[配置存储](../desktop/service-config.cjs)                                                                    |

外部连接按各自入口启用：输入回填执行目标校验；Codex 发布需要用户确认；DSH 文件交接
默认关闭，Float Record 端已实现，真实宿主联调仍待验收。SenseVoice 本地识别和旧档案迁移
尚未接入。详细边界见 [整合记录](VOICE_DESK_INTEGRATION.md) 和 [嵌入契约](EMBEDDING.md)。

## 文档功能架构

![项目文档功能架构](architecture/float-record-document-workflow.svg)

[PNG 图片](architecture/float-record-document-workflow.png) ·
[可编辑 SVG](architecture/float-record-document-workflow.svg)

会前输入公司名即可联网调研并自动生成初稿，官网可选。调研仅需百炼密钥，提示和沟通整理
还需配置文字模型。已有人工或录后文档不会被调研覆盖，正文统一在项目文档阅读区查看。

通话提示显式开启，普通录音开始时固定项目、资料类型和文档版本。同一混合音源分别用于
本地录音与流式识别；近期谈话和文档节选用于生成建议，并逐字核对文档引用。文档过长时
选择有限节选，未使用向量数据库或独立知识图谱。暂停和停止释放提示链路，提示失败不停止本地录音。

录音成功保存后归档原件并分段转写，导入文件进入相同处理链路。原文先按客户、内部或未知
类型分组，每类分别请求文字模型、校验原话引用，再整体提交新版本。公开资料保留独立来源，
内部分析与客户沟通分区，未知内容待核对；资料类型不代表客户已确认。已有版本继续保留，
下一通录音读取新的参考版本。

| 图中模块               | 当前代码入口                                                                                                                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 企业联网调研与自动初稿 | [research.cjs](../desktop/presales/research.cjs)、[jobs.cjs](../desktop/presales/jobs.cjs)                                                                                                     |
| 同源录音与实时识别     | [采集控制](../renderer/capture-controller.js)、[PCM 分流](../renderer/pcm-tap.js)、[流式 ASR](../desktop/stream-asr.cjs)                                                                       |
| 通话上下文、建议与浮层 | [Guidance](../desktop/guidance.cjs)、[HintEngine](../desktop/presales/hint-engine.cjs)、[文档节选与引用校验](../desktop/presales/guidance-context.cjs)、[浮层](../desktop/guidance-window.cjs) |
| 归档与录后转写         | [archive.cjs](../desktop/presales/archive.cjs)、[audio.cjs](../desktop/presales/audio.cjs)、[cloud.cjs](../desktop/presales/cloud.cjs)                                                         |
| 分型文档生成与原子保存 | [document.cjs](../desktop/presales/document.cjs)、[document-sections.cjs](../desktop/presales/document-sections.cjs)、[store.cjs](../desktop/presales/store.cjs)                               |
| 统一阅读、版本与导出   | [阅读组件](../renderer/document-reader.js)、[工作台](../renderer/presales-view.js)、[项目入口](../desktop/presales-panel.cjs)                                                                  |

## 格式与验证范围

SVG 保留可搜索文字、独立样式、标题与描述，无脚本或外部图片、字体依赖；系统字体存在差异时，
文字观感可能变化。PNG 为固定排版的分享版本：整体图 2400 × 1710，文档图 2400 × 1920。
两图采用静态布局，适合 README、浏览器预览和汇报文档。

本轮只增加架构说明和图稿，未改变应用行为或用户数据。布局与链接检查见
[测试日志](../TEST_LOG.md)，真实设备与云端联调结果仍按原记录区分。
