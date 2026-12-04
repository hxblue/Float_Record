# Float Record · 1.1.0

小型透明置顶的 Windows 六边形录音悬浮窗，按 `PRD_MODULE.md` 持续迭代。蓝黄 HJ Logo、机械灰六分环、玻璃蓝录音板与陶土色设置页保持统一风格。

本项目从 `Qiu-zip/HJ-Agent-autoloop` 的 `Float_Record/` 拆为独立仓库 [hxblue/Float_Record](https://github.com/hxblue/Float_Record)。提交历史、本地改动及后续分支约定见 [仓库说明](docs/REPOSITORY.md)。

## 启动

推荐使用桌面 **Float Record** 快捷方式，或项目内 **Start Float Record.lnk**，均为无控制台启动。兼容 CMD 转交后立即退出，Windows 创建的 CMD 首帧仍可能短暂显示。

```powershell
git clone https://github.com/hxblue/Float_Record.git
cd Float_Record
npm ci
npm run desktop:launcher
```

该命令在本机用户目录构建带 Logo 的 GUI 启动器，并生成项目及桌面快捷方式。移动项目或换电脑后重新运行。开发调试使用 `npm run desktop`，浏览器预览直接打开 `index.html`；目录与磁盘操作只在桌面版提供。

## 当前交互

Windows 桌面版可在右下角录音设置启用 **输入框口述**，用鼠标侧键将口述填入其他应用。使用方法见[用户指南](docs/USER_GUIDE.md#把口述填入当前输入框)。

首次使用调研、识别或文档整理，在 **录音设置 → 服务配置 · API Key** 填写百炼及文档模型服务；售前项目左侧也可打开。密钥在本机加密保存，新任务立即使用，不需要配置环境变量。[服务配置说明](docs/USER_GUIDE.md#服务配置)

| 部位 | 操作 |
| --- | --- |
| Logo | 单击开始/暂停/恢复；快速双击结束 |
| 右上环 | 空闲退出；暂停时恢复；录音时屏蔽 |
| 右中环 | 空闲开始；录音或暂停时结束；启动中取消 |
| 右下环 | 空闲打开独立设置窗口；录音时暂停 |
| 左上环（中央预览为麦克风） | 空闲时开始任务口述，实时字幕向左展开；再点结束并保存口述稿 |
| 左中环（中央预览为列表） | 打开任务面板，选旧稿、工作区和 Codex 会话 |
| 左下环（中央预览为对话框） | 打开同一任务面板的“执行与回复”页 |
| 整块半透框架 | 拖动原生窗口，松手不误触单击；可跨扩展屏内部接缝，不能越出屏幕并集 |

可用环悬停或键盘聚焦时，操作图标从对应方向切入中央 Logo。会议录音向右显示计时、波形和音源，任务口述向左显示计时和百炼实时字幕，两者复用同一块玻璃蓝信息板。框架外透明边角及信息板穿透鼠标。

设置支持音源、结束后打开文件列表、录音存储目录、默认下载目录、输出格式。WebM/WAV 可选，另按本机编码支持加入 M4A/Ogg；当前机器已实测 WebM、WAV、M4A 输出。WAV 为 PCM16 转换，转换失败保留正确扩展名的原始录音。

“录音设置 → 售前项目”打开同一应用的项目工作台。建立档案并关联后续录音后，普通会议录音保存成功即归档、分段转写并更新项目文档。支持原录音导入、停止与继续处理、文字补充、人工初稿和版本导出。语音转写使用百炼，文档整理复用现有任务稿服务配置；首次使用先按 [售前项目说明](docs/USER_GUIDE.md#售前项目与录音文档闭环) 配置服务。任务口述和输入框回填继续使用各自入口。该分支当前完成首阶段闭环，轻声台其他能力见 [整合范围](docs/VOICE_DESK_INTEGRATION.md)。

项目沟通文档按“客户沟通”和“内部讨论”固定分区，分别显示原话依据，资料类型在录音开始时固定。内部分析与客户意见分别整理，来源未知的内容单列待核对。两部分共用一份文档和版本历史，旧版本保留；已有项目点“根据沟通记录更新”可生成新的分区版。

只知道客户公司名时，可点击工作台左侧“从公司名称开始调研”，输入公司名称和可选官网即可开始，不要求先填项目编号、负责人或录音。前面的“会前调研”只显示操作和进度，正文与来源统一在下方“项目文档”阅读，不重复展示。成功后自动生成带来源、检索时间和待核实标记的初始文档，可直接点击“开启通话提示”。企业调研只需百炼密钥，通话提示还需文档模型配置。[公司调研说明](docs/USER_GUIDE.md#从公司名称开始调研)

桌面录音完成后自动写入配置的存储目录，默认 `app.getPath('userData')/recordings`；文件页支持多选/全选/反选、批量下载与删除、打开缓存和下载文件夹。同名下载加序号，删除缓存不影响已下载副本。列表为本次会话；磁盘缓存保留，重启后可从缓存文件夹找回，暂不重建历史列表。缓存失败时保留内存录音供下载，退出前务必导出。

通话中需要沟通建议时，完成会前调研后直接点击“开启通话提示”，也可使用已有人工方案或录后文档。开启会同时关联当前项目，显示“已开启 · 等待录音”；普通录音期间在不抢焦点的浮层中给出简短追问和文档依据，参考版本在开始时固定。需要覆盖通话双方时选择“全部音源”。录后继续将调研背景与沟通记录整理到新版本，已有版本保留。[使用方法](docs/USER_GUIDE.md#通话中的文档沟通提示)

## 开发验证

```powershell
npm run quality
npm run desktop:smoke
npm run desktop:audio-smoke
npm run desktop:presales-smoke
npm run desktop:guidance-smoke
npm run desktop:research-smoke
npm run desktop:services-smoke
npm run desktop:sections-smoke
npm run desktop:instance-smoke
npm run desktop:handoff-smoke
```

自动测试及本轮执行结果见 [测试日志](TEST_LOG.md)。`quality` 检查工程标准、格式、零警告 ESLint、JavaScript 语法和单元测试。真实 Chromium 合成麦克风验证三种容器、暂停/恢复、缓存、批量下载/删除；隐藏单实例启动和 outbox 实际交付/失败回退检查通过，交接默认关闭。`desktop:visual-smoke` 另输出实际窗口截图至忽略的诊断目录。检查不代表真实 DSH/Voice 宿主、真实设备、系统 loopback、长录音和混合 DPI 跨屏均已人工验收。

## 文档与回退

输入框旁的实时字幕、停留审阅与续说已接入，操作见[用户指南](docs/USER_GUIDE.md#把口述填入当前输入框)，设计取舍见[交互方案](docs/INPUT_POPOVER_PROPOSAL.md)。

第一版任务面板已接入。桌面版可选回原型旧稿或新建草稿，编辑后自动保存。选工作区后可按名称查找会话、粘贴完整 ID，或选择发送时新建。点开草稿可原位续说，顶部可整理或确认发布 Codex 任务；新建和空闲会话只读，已打开的目标会话沿用原权限，执行页显示最近一次回执。[实际操作](docs/USER_GUIDE.md#任务面板)。

- [使用说明](docs/USER_GUIDE.md)：启动、录音、目录、格式、批处理、日志与恢复。
- [嵌入开发](docs/EMBEDDING.md)：窗口、状态、内部 IPC、文件所有权、配置和安全边界。
- [架构图](docs/ARCHITECTURE.md)：整体应用与项目文档闭环两张架构图，提供 SVG 和 PNG。
- [DSH 外部文件交付协议](docs/DSH_HANDOFF.md)：受支持的单实例启动/唤起方式、默认关闭的 outbox、正式完成清单及恢复/去重约定。仅 Float Record 端已实现并自动验证，真实 DSH/Voice 联调待做。
- [贡献约定](CONTRIBUTING.md)、[工程标准](docs/ENGINEERING_STANDARDS.md) 与 [技术债清单](docs/TECH_DEBT.md)：格式、错误处理、状态/IPC/并发契约、模块边界、文件上限和渐进拆分顺序。
- [更新日志](CHANGELOG.md)、[测试日志](TEST_LOG.md)、[仓库说明](docs/REPOSITORY.md)。
- 原工作区记录的 2026-10-22 完整副本与 2026-10-28 源码快照未收入独立仓库，不能当作新克隆随附的备份；历史位置与恢复条件见 [技术债记录](docs/TECH_DEBT.md#回退)。

PRD 原有人工 `[√]` 保留，新实现为 `[o]` 待审；“真值”区记录最新行为，不代替人工通过。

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
