<h1 align="center">Float Record · 轻声台</h1>

<p align="center"><strong>用一枚悬浮窗记录交流，让项目文档跟上每一次沟通。</strong></p>

<p align="center">
  <a href="#可以用它做什么">核心能力</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#产品效果">产品效果</a> ·
  <a href="#项目文档如何持续更新">文档工作流</a> ·
  <a href="#整体架构">系统架构</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-桌面应用-3278b8" alt="Windows 桌面应用">
  <img src="https://img.shields.io/badge/Electron-45-47848f?logo=electron&amp;logoColor=white" alt="Electron 45">
  <img src="https://img.shields.io/badge/JavaScript-原生页面-c6a53c?logo=javascript&amp;logoColor=white" alt="原生 JavaScript">
  <img src="https://img.shields.io/badge/version-1.1.0-537260" alt="版本 1.1.0">
</p>

Float Record 是面向 Windows 的悬浮窗录音与沟通辅助工具。平时驻留桌面，以六边形悬浮窗控制录音、口述和任务；进入售前项目后，从公司名称调研开始，在通话中参考项目文档给出沟通建议，结束后将录音整理为有原话依据的新文档版本。

**录下交流、准备下一问、积累项目资料**，都在同一个应用中完成。会议录音、输入框口述和 Codex 任务口述保留各自入口，适合客户沟通、内部项目讨论和日常开发。

<p align="center">
  <img src="assets/readme/recording.png" alt="悬浮窗录音：计时、波形和音源" width="560"><br>
  <sub>实际悬浮窗截图，使用合成音源。右侧展开录音状态，周围六分环连接设置、口述和任务。</sub>
</p>

## 可以用它做什么

| 场景 | 提供的能力 |
| --- | --- |
| 随手录音 | 置顶悬浮窗控制开始、暂停与结束，显示计时和波形；支持麦克风、系统音频及混合音源。 |
| 会前准备 | 只输入公司名称即可联网调研，自动形成带来源和检索时间的初始项目文档，官网选填。 |
| 通话辅助 | 结合近期谈话与固定的参考文档版本给出简短追问，附文档原句，在不抢焦点的浮层展示。 |
| 录后整理 | 原录音归档、分段转写，按“客户沟通”和“内部讨论”分别整理，保留原话依据与文档历史。 |
| 已有资料接入 | 导入录音、补充文字或填写人工初稿；文档统一阅读、编辑、切换版本和导出。 |
| 口述输入与开发任务 | 用鼠标侧键或快捷键将口述填入输入框；也可整理为任务草稿，确认后发送到 Codex 会话并查看回复。 |

## 快速开始

当前以源码方式运行。需要 **Windows、Git、Node.js 24 或更高版本**；下列命令使用仓库锁定的依赖版本：

```powershell
git clone https://github.com/hxblue/Float_Record.git
cd Float_Record
npm ci
npm run desktop
```

启动后，单击中央 Logo 开始录音，再点暂停或恢复，快速双击结束。**左下环直接打开售前项目，左中环打开任务面板，右下环打开录音设置，空闲时右上环退出应用**；录音期间先结束，再退出。六分环显示当前操作的小图标，悬停或键盘聚焦时，中央显示对应图标和名称。

希望以后直接双击启动，可运行 `npm run desktop:launcher`，生成桌面 **Float Record** 和项目内 **Start Float Record.lnk**。快捷方式通过 GUI 启动器启动应用；移动项目或换电脑后重新生成。需要 PATH 中的 Node.js 和 Windows 自带 .NET Framework C# 编译器。[完整操作说明](docs/USER_GUIDE.md#启动和退出)

### 配置识别与模型服务

在 **录音设置 → 服务配置 · API Key** 填写服务；售前项目左侧也有相同入口。密钥使用 Windows 系统加密存储，保存后新任务立即生效，无需设置 API Key 环境变量。

| 想使用的功能 | 需要准备 |
| --- | --- |
| 本地录音、回听、下载与文件管理 | 无需 API Key。 |
| 公司名称调研与会前初稿 | 百炼 API Key。 |
| 实时口述、录音转写 | 百炼 API Key；录后解码通常还需要本机 FFmpeg。 |
| 通话提示、录后文档和草稿整理 | 百炼识别配置（涉及音频时），以及 DeepSeek 或公司中转站的模型、地址与 API Key。 |
| Codex 会话查询和任务发布 | 本机可运行、已完成配置的 Codex CLI。 |

录后导入与格式转换使用 PATH 中的 `ffmpeg`，也可用 `FLOAT_RECORD_FFMPEG` 指定可执行文件路径。16 kHz 单声道 PCM16 WAV 可直接分段。首次使用建议先完成一次短录音，再进入项目工作流。[服务配置与音频要求](docs/USER_GUIDE.md#服务配置)

### 从一个公司名开始

1. 点击六边形 **左下环 → 售前项目**，再点击 **从公司名称开始调研**。
2. 输入公司名称，开始联网调研。成功后，在下方 **项目文档** 查看初稿与公开来源。
3. 点击 **开启通话提示**，确认资料类型和音源。需要覆盖电脑通话双方时，选择 **全部音源** 并核对系统播放声音是否被捕获。
4. 用悬浮窗开始普通录音，通话中查看建议；结束并保存后，等待转写和文档新版本。

公开调研是待核实资料，模型文档是草稿。用于对外沟通前，请核对企业主体、信息时效和原话依据。[完整项目操作](docs/USER_GUIDE.md#售前项目与录音文档闭环)

## 产品效果

以下为真实 Electron 窗口的自动化截图，使用合成音源和预设调研、识别及模型响应。它们展示界面与流程，不代表真实客户资料或云端模型效果；图片可点击查看原尺寸。

### 会前资料，统一在项目文档阅读

公司调研成功即生成初稿。版本、编辑和导出集中在工具栏，准备状态与正文分开呈现，公开来源随文档版本保留。

![项目文档：版本工具栏、会前准备状态与正文](assets/readme/project-document.png)

### 通话中查看有文档依据的建议

沟通提示附参考文档原句，在独立浮层展示。可以查看建议并继续交流，浮层不抢输入焦点。

<p align="center">
  <img src="assets/readme/call-guidance.png" alt="沟通提示浮层：简短追问和文档原句" width="520">
</p>

### 客户沟通与内部讨论分别保留

录后文档将客户交流和内部分析分区，无法判断来源的内容单列待核对，各部分保留对应原话依据。

![项目文档：客户沟通、内部讨论与来源待核对](assets/readme/document-sections.png)

## 项目文档如何持续更新

工作流分为会前、通话中和录后三个阶段。同一份项目文档连接三个阶段，每次保存保留旧版本。

| 阶段 | 输入与处理 | 得到什么 |
| --- | --- | --- |
| 会前调研 | 公司名称 + 可选官网 → 百炼联网检索 → 校验正文和来源 | 自动生成参考初稿，保留检索时间和待核实标记。已有人工稿或录后文档受到保护。 |
| 通话提示 | 同一录音音源分流识别，近期谈话 + 文档节选 → 文字模型 → 校验引用 | 不抢焦点的沟通建议。参考版本在录音开始时固定，通话中不自动改写文档。 |
| 录后更新 | 录音成功保存 → 项目归档 → 分段转写 → 按资料类型分别整理 | 带原话依据的新文档版本，保留公开背景、客户沟通与内部讨论。 |

![项目文档架构：会前调研、通话提示与录后分型整理](docs/architecture/float-record-document-workflow.png)

**资料类型在录音开始时固定。** 客户沟通与内部讨论先分组，再分别请求模型整理；未知来源独立保留。两类内容使用统一文档和版本历史，客户沟通标签表示记录来源，客户是否确认仍需核对。

提示服务中断时，本地录音继续；录后处理失败时，保留原件、已完成转写与旧文档，可继续处理。导入录音进入相同流程，目前支持单文件 1 GB、两小时以内的音频。[分区规则与失败恢复](docs/USER_GUIDE.md#客户沟通与内部讨论分区)

## 整体架构

Renderer 负责桌面交互和音频采集，受限 preload 与 IPC 连接 Electron main。Main 管理窗口、文件、项目任务、服务配置与外部交接；项目档案和文档历史保存在本机，识别、搜索和模型调用按启用的功能执行。

![整体架构：桌面页面、IPC、应用服务、本地持久化与外部接口](docs/architecture/float-record-overview.png)

两图提供 [可编辑 SVG 与源码映射](docs/ARCHITECTURE.md)。架构图的视觉组织参考 [interview-agent](https://github.com/30bef100w/interview-agent)，模块与连线对应本项目实现。

### 技术栈与目录

| 层次 | 技术与职责 |
| --- | --- |
| 桌面应用 | Electron 45、透明置顶窗口、单实例、Windows 原生输入与焦点处理。 |
| 界面与采集 | 原生 JavaScript / HTML / CSS、MediaRecorder、Web Audio、16 kHz PCM 分流。 |
| 识别与调研 | 百炼 Qwen 联网搜索、录后 ASR、Paraformer 流式识别；FFmpeg 处理录后音频转换。 |
| 文字模型 | DeepSeek 官方接口或可配置的 OpenAI Chat Completions 兼容中转站。 |
| 数据与密钥 | 本地文件、项目 JSON、原子保存、文档历史、系统 safeStorage 加密配置。 |
| 工程验证 | Node.js 测试、ESLint、Prettier、语法与工程门禁，以及真实 Electron 的合成音源 smoke。 |

```text
app.js / index.html      悬浮窗页面与应用装配
renderer/                录音采集、设置、任务、项目文档和建议界面
desktop/                 Electron main、preload、窗口、口述和文件交接
  presales/              企业调研、项目归档、识别、文档生成与存储
shared/                  状态、IPC 与共享契约
tests/                   单元与桌面自动验证
scripts/                 工程标准与语法检查
Resources/               Logo 与应用图标
assets/readme/           合成数据的产品截图
docs/                    用户指南、架构图、集成说明与工程约定
```

## 数据与当前范围

录音默认保存在应用用户目录，可在设置中修改缓存和下载位置；项目保存独立原件副本。录音文件列表展示本次会话，重启后可从缓存文件夹找回磁盘文件，目前不重建历史列表。API Key 加密存储在本机，配置页不会回显已保存密钥。

启用云端功能会发送相应资料：企业调研发出公司名称和可选官网；转写发送音频；通话提示发送当前音频、近期谈话和文档节选；文档整理发送相关原文和人工参考。任务发布仅在确认后发送到所选 Codex 会话。[数据边界](docs/EMBEDDING.md)

轻声台的公司调研、通话提示、录音导入和项目文档能力已接入同一应用。SenseVoice 本地识别、旧档案迁移及结构化客户需求确认尚未接入；DSH / Voice 的可选 outbox 已在 Float Record 端实现，真实宿主联调仍需验收。[整合范围](docs/VOICE_DESK_INTEGRATION.md)

## 开发与验证

```powershell
npm ci
npm run desktop
npm run quality
```

`quality` 执行工程门禁、Prettier、零警告 ESLint、语法检查和单元测试。浏览器直接打开 `index.html` 可预览悬浮窗，文件目录、项目处理和原生输入等桌面能力需要 Electron。

<details>
<summary>桌面与音频 smoke 命令</summary>

```powershell
npm run desktop:smoke
npm run desktop:audio-smoke
npm run desktop:presales-smoke
npm run desktop:guidance-smoke
npm run desktop:research-smoke
npm run desktop:services-smoke
npm run desktop:sections-smoke
npm run desktop:input-smoke
npm run desktop:instance-smoke
npm run desktop:handoff-smoke
npm run desktop:visual-smoke
```

自动音频验证默认使用合成音源，搜索、识别和模型使用显式测试替身。`visual-smoke` 输出实际窗口截图至忽略的诊断目录。自动检查结果、真实设备、云端和外部宿主验收分别记录在 [测试日志](TEST_LOG.md)。

</details>

<details>
<summary>六分环操作速查</summary>

| 部位 | 操作 |
| --- | --- |
| 中央 Logo | 单击开始 / 暂停 / 恢复；快速双击结束。 |
| 右上环 | 空闲退出；暂停时恢复；录音时屏蔽。 |
| 右中环 | 空闲开始；录音或暂停时结束；启动中取消。 |
| 右下环 | 空闲打开设置；录音时暂停。 |
| 左上环 | 空闲开始任务口述，再点结束并保存口述稿。 |
| 左中环 | 打开任务面板，选择草稿、工作区和 Codex 会话；在面板内切换“执行与回复”。 |
| 左下环 | 直接打开售前项目；录音和暂停期间仍可查看项目工作台。 |
| 半透框架 | 拖动原生窗口；松手不误触单击。 |

</details>

## 文档与协作

- [用户指南](docs/USER_GUIDE.md)：录音、音源、项目文档、服务配置、口述回填与恢复。
- [架构说明](docs/ARCHITECTURE.md) · [嵌入与 IPC 契约](docs/EMBEDDING.md) · [DSH 文件交付协议](docs/DSH_HANDOFF.md)。
- [贡献约定](CONTRIBUTING.md) · [工程标准](docs/ENGINEERING_STANDARDS.md) · [技术债与回退记录](docs/TECH_DEBT.md)。
- [更新日志](CHANGELOG.md) · [测试日志](TEST_LOG.md) · [仓库来源与分支约定](docs/REPOSITORY.md)。

本项目从 [Qiu-zip/HJ-Agent-autoloop](https://github.com/Qiu-zip/HJ-Agent-autoloop) 的 `Float_Record/` 提取为独立仓库，保留子项目历史，再逐步整合轻声台能力。运行依赖、用户音频、档案和密钥不进入版本库。

欢迎通过 [Issues](https://github.com/hxblue/Float_Record/issues) 反馈问题。协作前阅读贡献约定；PRD 中已有人工验收标记保持原样，自动测试通过与人工验收分别记录。

## 治理真源

| 标识 | 路径 | 状态 |
| --- | --- | --- |
| float-record.requirements | PRD_MODULE.md | 正式 |
| float-record.engineering | docs/ENGINEERING_STANDARDS.md | 正式 |

## 治理引用

| 类型 | 路径 |
| --- | --- |
| 规则 | AGENTS.md |
| 规则 | CONTRIBUTING.md |
