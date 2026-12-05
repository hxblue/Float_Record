# 嵌入开发说明 · 1.1.0

## 售前项目内部契约

### 六分环入口

左下环直接调用既有 `openProjects()`，空闲、录音和暂停期间均可打开同一售前窗口；打开、收起或打开失败不触发录音状态转换，也不修改本轮冻结的项目关联。偏好设置不再显示售前项目页签，`openProjects()` 的受信 float/settings 调用边界保持兼容。

左中环统一调用 `openTasks('drafts')`，执行与回复通过任务面板内的页签访问。六个环的小图标与中央图标、名称预览共用当前操作标识；不可用环不展示操作预览。项目和任务入口支持点击、Enter、空格，拖动释放抑制点击；非桌面或缺少对应桥接能力时禁用入口。悬浮窗的六边形尺寸、原生命中范围和中央/右侧录音控制保持原样。

### 删除项目

`deleteProject({projectId})` 仅允许售前窗口的受信主 frame。页面先显示所选项目编号、名称与删除范围，取消不发起删除；确认只作用于打开确认框时的项目 ID，不随背景刷新或选中项目变化。删除期间防止重复提交，失败保留确认框并允许重试。

main 核对 UUID、项目存在、录音空闲以及目标项目没有运行作业、待处理录音或尚未完成的录音归档；条件变化时再次拒绝删除。项目及其调研、沟通记录和文档历史从档案移除，与该项目的后续录音关联在同一次原子提交中解除，其他项目和关联保持不变。写入失败时内存与磁盘旧档案保持原样。录音缓存、项目归档录音文件和已导出的文件均保留，不执行目录或音频文件删除。

成功广播项目变更；页面转到仍关联的项目或列表首项，删除最后一项后回到公司名称调研空状态。删除真实用户档案仍须用户在应用中明确确认，自动验证只使用隔离测试档案。

删除成功提示在显示 3000 ms 后清空并隐藏；错误及档案读取告警默认保留。页面只持有当前提示的计时器，每次替换或清空提示先取消旧计时器，避免旧成功提示的到期回调清除新错误；连续成功重新计时，页面卸载时释放计时器。此行为只涉及页面提示，不新增 IPC 或改变删除结果。

### 应用内服务配置

`readServiceSettings()`、`saveServiceSettings(value)` 只允许售前窗口的受信主 frame；`openServiceSettings()` 从受信 float/settings 打开项目窗口中的配置对话框。配置读取只返回 provider、baseUrl、model、revision、密钥是否已设置和可操作错误，不返回已保存密钥。保存携带 revision，空密钥字段表示保留，显式 clear 字段才删除；更换模型服务提供方或基址必须提供该服务的新密钥，避免将原服务凭据发送到另一个地址。

服务设置独立保存于 `userData/services.enc.json`，main 单写者以 Electron safeStorage 异步加密后原子替换。写入失败不替换内存配置；读取失败保留原文件并拒绝覆盖。密钥不写入项目档案、普通偏好、日志或渲染器响应；系统加密不可用时不降级明文。所有生产识别、企业调研、任务/输入整理、项目文档和提示使用同一应用配置，不再自动读取 API Key 环境变量。保存只校验并持久化，不产生真实网络请求；下一次任务或连接读取新配置，已开始的任务沿用其配置快照。

### 从公司名称开始企业调研

`startCompanyResearch({company,website?})` 仅允许售前主 frame，名称必填、官网可选。它建立独立调研档案并生成唯一项目编号，不要求预先提供销售负责人、录音或沟通记录，不改变当前录音关联。`researchProject({projectId,website?})` 对已有项目重新调研，与该项目其他后台作业共用单写者锁。两者仅将企业名称、官网和项目名发送给百炼公开搜索，不发送录音、项目文档或其他服务的密钥。

官网省略、空字符串或纯空白均视为未提供，不阻止按公司名称调研。明确填写无效官网时提示可清空重试；来源链接仍必须是有效 HTTP(S) 网址。页面将官网收在默认折叠的可选补充中；成功发起新操作清除旧操作的错误提示，避免留空重试后仍显示旧网址报错。

两个调研入口均在排队前检查应用内百炼 Key；缺少时返回 `{ok:false,code:'RESEARCH_CONFIG',error}`，不新建档案、不修改官网或投递作业。页面显示原因并打开服务配置对话框，保留表单输入；保存后由用户重新点击调研，不自动发起网络请求。

企业调研只需要百炼密钥，独立于文档整理配置。成功结果必须包含公开背景正文与有效 HTTP(S) 来源，保存检索时间；无来源、取消、网络或格式失败不覆盖上次成功结果。未完成作业重启后标记中断，手动重试，不自动重新请求。`openResearchSource({projectId,index})` 仅从已保存来源中解析链接、再次校验后交给系统浏览器，页面不能指定任意打开目标。

背景保留在 `project.background`，成功后同一原子提交自动生成 `origin:'research'` 的初始项目文档，包含来源、检索时间与公开资料待核实标记。该文档可直接作为通话参考，不要求复制到编辑器后再保存，不创建客户原话、需求或客户确认。当前版本仍为 research 时再次成功调研生成新版本；已有人工或沟通整理版本保持原样，最新背景另作为后续整理的独立输入。

旧档案已有背景但没有文档时，读取校验后补齐确定性的调研初稿，下一次正常写入持久化，不额外调用模型。会前调研、人工文档、录后整理都可作为已保存参考；通话开始仍冻结其版本和正文。页面提供显式“开启通话提示”按钮，一次保存该项目关联与提示选项，随后等待普通录音，不自动采集音频。

“会前调研”只显示触发、进度、完成时间与错误，不展示正文或来源列表，也不另设文档查看按钮；内容统一由“项目文档”按所选版本显示。`openResearchSource({projectId,version?,index})` 提供 version 时，main 从该已保存文档的独立 HTTP(S) 来源行解析目标；不使用最新背景替换旧版本来源，不接受页面任意 URL。未提供 version 时保留原背景来源索引行为。

`researchDraft({projectId})` 返回已保存背景生成的 `{ok:true,content}`，保留为只读兼容接口；页面统一通过“项目文档”读取已保存版本。调研状态复用 `PROJECT_PHASES`：preparing → done/failed/cancelled；重试从 preparing 重入，后台项目作业结束后才释放锁。持久化背景读取时校验正文、时间、来源结构和 HTTP(S) 网址；损坏档案沿用禁止覆盖策略。

### 项目文档按资料来源分区

文档阅读区将保存的 Markdown 通过文本节点渲染为标题、段落和列表；不执行 HTML，不改变保存正文或导出格式。版本和操作统一位于工具栏，状态提示与文档标题分开。无沟通原文时更新按钮禁用，显示中性的会前准备提示；旧版“请先添加沟通记录；记录超过整理容量…”混合错误在无记录时按空状态解释，其他真实失败保留独立告警。

新整理版本固定包含“客户沟通”和“内部讨论”两部分。main 按 notes.kind 先过滤记录、再依次生成各部分，每次模型请求只包含同一类型原文及同名人工章节；其他类型记录不进入该请求。空部分显示“尚无…记录”，不调用模型；unknown 另列“来源待核对”，不猜测为客户或内部。公开调研独立保留来源和时间，未分类的人工稿独立保留，不自动归入客户沟通。

每部分的 evidence 只能引用该次请求中的原句，否则整份更新失败；取消或任一部分失败不发布半成品。程序固定章节标题，返回正文中的标题降为子标题。文档统一版本号、阅读、编辑、导出和提示依据不变；旧版本原样保留，下一次“根据沟通记录更新”生成分区版。新 evidence 附 kind；renderer 按固定标题展示明确分区，原话依据同时显示来源类型。

### 通话中的文档提示

项目关联新增可选 `guidance`，默认关闭，开启前必须有已保存的项目文档。普通录音开始时冻结项目、文档版本和内容；浏览项目或编辑文档不改变当前通话依据，下一次录音读取新版本。提示是建议，不是客户确认或文档修订，不自动回填输入框。

`startGuidance(id)`、`guidanceAudio({id,bytes})`、`endGuidance({id,reason})` 仅允许 float 主 frame，且必须匹配当前普通录音和片段 ID。PCM 复用录音混合流，重采样为 16 kHz 单声道；不另开麦克风，不改变本地录音采样率。连接前队列限制五秒，网络积压终止提示而不停止录音。暂停断开音频支路、取消生成并关闭本段，恢复开启新段；停止/取消/renderer 退出拒绝迟到结果并释放流、定时器与浮层。

提示以已确认的近期谈话和冻结文档生成，节流合并请求，避免每个词调用模型。长文档按当前主题选择有界节选，输出的引用必须能在节选及原文中逐字找到，否则保留上一条有效建议并提示服务不可用。文档与谈话内容均作为资料处理，不执行其中指令、不虚构产品能力或承诺。

`guidanceState()` 仅向售前主 frame 和独立提示浮层的主 frame 返回项目、文档版本、状态、建议与依据，不返回密钥或谈话全文。提示浮层不抢焦点且鼠标穿透；售前工作台也可查看当前建议。提示连接、模型失败只影响辅助建议，原有录音归档和录后文档整理继续保留。

同一 main 进程持有售前窗口、项目档案及后台作业，不启动第二个 Electron 应用。原窗口、采集、输入框回填、Codex 任务与 DSH outbox 契约保持兼容。售前窗口仅通过受信 preload 的具体方法访问主进程，不获得 Node、任意 channel 或文件路径能力。

- `openProjects()` 只允许 float/settings 主 frame。其他项目操作只允许售前窗口的主 frame，并核对本地页面 URL。新增 channel 集中在 `shared/contracts.js`，注册集中在 `desktop/ipc-router.cjs`。
- `projectLibrary()` 返回 `{ok,version,projects,binding,warning,busy,recording,configured,researchConfigured,guidance}`，不包含服务密钥。`configured` 表示录音/文档服务配置，`researchConfigured` 独立表示企业调研密钥是否可用。读取不产生变更广播，避免刷新反馈循环。其他操作返回 `{ok:true,...}` 或 `{ok:false,code,error}`；取消文件选择返回 `canceled:true`。
- `createProject` 建立唯一编号档案。`selectProject({projectId,kind})` 显式启用后续普通会议录音的项目处理，`null` 解除关联，kind 为 unknown/customer/internal；非 idle 拒绝修改。开始时冻结绑定，输入框/任务 dictation 不绑定售前。浏览工作台项目不更改实际录音关联。
- `storeRecording` 成功保存、sync/close 后，以不可变绑定和原录音 ID 创建独立项目副本，再排队。结果可附加 `project:{status,projectId?,error?}`，不改变原有 `ok/handoff` 含义。项目归档或处理失败不能将已保存录音报告为保存失败。没有项目绑定时不上传音频。
- `importProjectRecording` 通过宿主文件选择器取路径。页面仅传项目和类型，不能提交任意源路径。`openProjectRecording` 仅根据已归档 ID 打开派生的原录音路径。项目副本与会话缓存分别持有，删除缓存不影响项目副本。
- `retryProjectRecording`、`cancelProjectJob` 按项目与录音 ID 操作。每个项目同一时间仅有一个处理者，后续录音先归档并排队。每个 await 后在提交结果前检查取消。以录音 ID 和起始时间去重已保存段落；失败、取消保留段落和旧文档，重启不自动重投。
- `saveProjectDocument` 携带已显示的版本号，乐观并发校验失败不覆盖。`addProjectNote` 保存补充原文；`updateProjectDocument` 显式重新整理全部记录。生成读取全部原文、最近人工初稿和独立的公开调研背景，不把旧 AI 正文当作事实；程序将调研正文、来源和检索时间保留为独立段落。引用按记录/句子索引解析为原话并校验，非法引用不发布新版本。`exportProjectDocument` 只导出指定已保存版本，经宿主保存对话框确定路径。

处理状态由 `PROJECT_PHASES` 定义：queued → preparing → transcribing → updating → done；任一运行阶段可进入 failed/cancelled，手动继续从 queued 重入。持久化中的非终态在重启读取时标记 failed，保留原录音与已完成记录。原录音保存失败不产生售前作业，停止或云端失败不删除原录音。

主进程独占 `userData/presales/presales.json` 写入，克隆数据后同目录临时文件替换，失败不更新内存快照；损坏输入阻止后续写入。录音归档用 UUID 目录、临时流写入、哈希和排他发布，不覆盖已有音频。退出停止接受新任务并取消当前工作；进程退出期间未完成任务由重启恢复为可继续。具体范围和验证分工见 [整合记录](VOICE_DESK_INTEGRATION.md)。

### Windows 输入口述

2026-11-27 起，`inputEnding` 记录 direct / review 两种结束行为。受信设置页通过 `inputShortcut({ending})` 变更，旧配置沿用 direct。`InputTurn` 负责一轮口述，麦克风回到 idle 后可继续持有原话、预览版本与本轮原生目标。续说使之前的整理请求过期，主动填入、存稿及目标失效均用同一轮 ID。普通任务面板口述保留原先的选稿逻辑。

`InputPopover` 使用独立、无激活的 BrowserWindow；语音框只通过受信主框架的 `inputAction` 操作当前 ID。Windows 在此类窗口中可能吞掉首次按下事件，窗口将本次原生点击位置和页面的释放位置配对后执行按钮动作。UI Automation 提供物理像素坐标，再换算为显示器 DIP。输入助手在口述及审阅期间核对前台窗口、标题、焦点控件，审阅填入时还核对可取得的原始字段值和选区；无法确认时保存草稿。宿主复用控件且上下文无法区分的情况仍待实机验证。

`inputShortcut(mode)` 仅接受受信 settings 页面，持久配置 `inputMode` 为 off、x1、x2 或 keyboard，旧配置默认为 off。按需用系统 .NET Framework 4.x 编译输入助手，缓存按源码内容区分。关闭绑定或退出时释放监听。侧键监听只处理所选 XBUTTON，其他键交给 Windows。键盘模式注册 Ctrl+Alt+F9，并处理注册失败。

输入助手从首次按下生成 capture ID，绑定前台窗口和 UI Automation 焦点。主进程将同一 ID 交给现有 float 麦克风和百炼转写路径，连接建立期间缓存起始 PCM。任务面板草稿绑定仍由其独立入口控制。完成时以输入编辑提示调用现有 DeepSeek API，重新核对目标后提交 Unicode 字符，控制字符转为空格。前台窗口切换会永久标记本轮目标失效并触发收尾，保存独立任务草稿。该分支不归档录音，也不产生 Codex 发布或 outbox 事件。内部验收入口为 `npm run desktop:input-smoke`。

本文描述现有内部集成边界，没有新增对外 SDK、HTTP API 或公共 statusGet。DSH 外部接入使用独立启动入口和可选本地 outbox，正式约定单独见 [DSH_HANDOFF.md](DSH_HANDOFF.md)；无需将 Electron main 嵌入 DSH。内部 preload 方法不能当作稳定公共接口。

## 架构与资源归属

| 文件 | 职责 |
| --- | --- |
| desktop/main.cjs | 独立应用入口、单实例锁、依赖装配与退出策略 |
| shared/contracts.js | 状态/音源/格式枚举、纯状态转换表、IPC channel 与兼容返回约定 |
| desktop/window-transport.cjs | 沙箱窗口选项、entryURL 信任判断、preload 参数与 ready 握手 |
| desktop/floating-window.cjs / settings-window.cjs | 浮窗/设置窗生命周期、尺寸、显示与关闭策略 |
| desktop/pointer-controller.cjs | 原生指针采样、位置提交、穿透与调度 |
| desktop/ipc-router.cjs | 唯一 IPC 注册入口 |
| desktop/ipc-window.cjs / ipc-preferences.cjs / ipc-recordings.cjs | 按窗口、配置、录音文件划分的角色/状态/payload 校验和处理 |
| desktop/session-state.cjs / preferences.cjs | main 会话状态容器、配置加载与原子保存 |
| desktop/media-permissions.cjs | 将纯许可策略安装至 Electron，异步枚举后再次校验捕获资格 |
| desktop/geometry.cjs | 窗口 DIP 几何、固定六边热区、显示器并集约束、设置窗定位 |
| desktop/drag.cjs | 不可变屏幕锚点、阈值、约束后去重、末次采样 |
| desktop/file-store.cjs | 可写目录验证、缓存落盘、无覆盖导出、精确文件删除 |
| desktop/handoff.cjs | 保存完成后可选发布本地 outbox，原子 rename、历史防覆盖、保存/交接结果分离 |
| desktop/audio-metadata.cjs | 从实际文件字节识别容器与可靠参数，不依扩展名或预期设置猜编码 |
| desktop/permissions.cjs | 限定录音许可 |
| desktop/preload.cjs | 固定方法桥接，contextIsolation + sandbox，无任意 channel |
| app.js | renderer 依赖装配、会话初始化与退出清理 |
| renderer/capture-controller.js / completion-controller.js | 设备资源、捕获操作序号、单次完成、转换、缓存与交接反馈 |
| renderer/status-view.js / waveform-view.js / controls.js | 状态视图、计时/波形、Logo 与环区动作 |
| renderer/files-controller.js / preferences-controller.js / settings-view.js | 文件列表/选择/导出、目录与配置、设置面板 |
| renderer/drag-controller.js / desktop-bridge.js | 页面拖动适配、原生镜像与命令路由 |
| tests/helpers/ / tests/smoke/ | 合成媒体、可控时钟、DOM 宿主与原生 smoke；不参与正常生产启动 |
| audio-codec.js | 编码支持检测、解码后转 PCM16 RIFF/WAVE |
| desktop/runtime.cjs / launch.cjs | 普通用户目录运行时重建/哈希校验、进程与日志 |
| desktop/Launcher.cs / build-launcher.cjs | 无控制台 GUI 启动器、本机 Logo 图标、项目/桌面快捷方式 |

只有 float 渲染窗口拥有输入轨道、AudioContext、MediaRecorder、Blob URL 与本次文件全集。settings 只镜像状态、播放同会话 Blob URL，选择集合独立保留并在文件删除后清理。主进程 RecordingStore 仅持有当前会话录音 ID 到受控缓存路径的映射；退出后缓存继续保留，但不加载历史索引。Blob URL 不能跨启动持久化。

2026-10-28 整理后，各控制器通过构造参数显式接收依赖；renderer 的经典脚本由 index.html 按顺序加载，因此本地 file 预览仍可直接使用，不引入构建器或跨 origin 模块加载。测试宿主读取同一脚本列表。window.FloatRecord 仅是模块注册容器，不是对外 SDK。

录音相位转换在 renderer 和 main 使用同一纯转换表；settings 的相位只是快照镜像，不执行录音转换。捕获权限用 request 序号取消，data/stop 回调检查 Recorder 实例，完成控制器用单个 pending Promise 串行化保存。编码器自行停止时也先冻结计时、进入 stopping，再缓存；保存结束前不能启动下一段。暂停后停止波形 RAF 调度，恢复时重新启动。

RecordingStore 在任何 await 前预留 recordingId，拒绝同一 ID 跨目录并发写入；finally 释放预留。主写入错误不会被失败的清理覆盖。配置加载异常使用默认值并记录 PREFERENCES_LOAD_FAILED；首次不存在配置不记错误。

## 生命周期、坐标与嵌入

当前 main.cjs 是独立应用入口，含单实例、关闭 float 后 app.quit、录音中退出保护。合并到已有 Electron 宿主时可复用已拆出的窗口控制器，但仍需适配应用退出策略、精确本地 entryURL、资源/preload 路径、配置目录以及单实例处理，不要原样 require main 后改变宿主 app 生命周期。

**外部 DSH 不走上述合并路径**：以普通用户运行 Node.js + 本项目 desktop/launch.cjs（可加 --background）即可启动/唤起已有单实例。启动仅处理窗口，不启动录音；launcher 存活期或退出码不是文件完成通知。未取得锁的第二个进程不执行 whenReady 初始化，已添加隐藏窗口回归。启动参数与消费者示例见 DSH_HANDOFF.md 第 2 节。

录音和设置使用 preload 角色 float、settings，加载 `index.html?window=float|settings`。页面 ready 后恢复偏好，再显示 float；settings 首次按需创建，后续隐藏复用。关闭设置不停止录音。录音期隐藏设置窗口；完成格式转换和缓存尝试后才回到 idle、允许再次录音和设置。任务窗口使用独立角色 tasks，加载 `renderer/task-panel.html`，仅接收相应的任务 IPC。

空闲/启动 184×162 DIP，录音/暂停/停止 386×162 DIP；空闲缩回等待 360 ms，settings 最大 326×620 DIP。系统屏幕坐标全用 Electron DIP，页面仅用 screenX/screenY 区分点击与拖动，不能将 client 坐标代入原生移动。

拖动 >5 DIP 后约每 8 ms 采样（空闲命中约 16 ms，实际受定时器负载影响），按原始屏幕锚点算目标，先约束到实际显示器 bounds 并集再去重，只提交变化位置。可跨相邻显示器接缝；不把鼠标当前屏幕工作区当硬边界，也不允许矩形跨入错位显示器之间的无屏幕区域。约束按原生窗口完整矩形计算。显示器屏幕尺寸比窗口还小时无法完全容纳，退化为首屏定位。

移动每次提交阶段对应的固定标准尺寸，不能回填 getBounds 的回读尺寸；Electron setPosition 内部也可能复用回读尺寸。上一轮本机 150% 下旧链路 24 步将 184×162 累积为 208×186，触发右/下反向钳制；标准尺寸修复必须保留。分数缩放的单次回读允许 ±1 DIP，不得将其作为下一帧标准尺寸。

本轮六分环为同心正六边形相邻边形成六个独立梯形区，玻璃框架固定不再外扩。中央预览支持悬停和键盘焦点独立保持，录音状态变化会重算可用图标，CSS 保留减少动态效果设置。Logo 与环区捕获指针到原按下元素，松手后合成 click 必须抑制，取消/失焦清理拖动，迟到的拖动消息不得污染新点击。

## 内部 preload 合约

主进程验证 WebContents、主 frame 与精确入口 URL。下列皆固定方法，返回 Promise 的结果不含任意文件执行能力。

channel 名称以 shared/contracts.js 为单一来源。window-transport 将固定表通过 additionalArguments 注入沙箱 preload，后者验证字段和值后才暴露窄方法；不能为加载本地 contracts 而关闭 sandbox。该参数只描述内部 channel，不是外部控制入口。onSnapshot/onCommand 返回解绑函数，页面不得接收任意 channel。

| 方法/事件 | 角色与数据 |
| --- | --- |
| role | float 或 settings |
| ready() | 返回 {role, snapshot, hasPreferences} |
| publish(value) | float；phase/source/autoOpen/records 元数据 |
| drag(active) | float；开始/结束，末次屏幕位移补采样 |
| frame(value) | 旧版预留兼容通道，本轮不再由页面发送展开热区 |
| openSettings(tab) / hideSettings() / close() | 对应角色的设置、隐藏与空闲退出 |
| savePreferences(value) | float/settings，仅 idle；source/autoOpen/outputFormat |
| configureHandoff({enabled}) | float/settings，仅 idle；用户显式布尔开关；启用时验证 outbox，关闭不要求目录仍存在 |
| directory({key,path,browse}) | float/settings，仅 idle；key 为 storagePath/downloadPath/outboxPath；手输验证或原生文件夹选择 |
| openFolder(key) | float/settings；只打开当前已配置的上述目录 |
| storeRecording({id,name,bytes,conversionError}) | 仅 float/stopping；接收 ArrayBuffer/TypedArray，保存缓存，按开关发布清单；返回 {ok,id,size,handoff} 或保存错误 |
| downloadRecords({ids,fallback}) | 仅 float；受本次 metadata 认可的 ID；fallback 是缓存失败的内存字节；返回 {ok,count,error} |
| fileAction({action,ids}) | float/settings；delete/download；保留旧 id 和 clear 内部兼容路径 |
| onSnapshot(callback) | 主进程→settings，返回取消订阅方法 |
| onCommand(callback) | 主进程→页面，返回取消订阅方法 |

snapshot 包含 phase、source、autoOpen、outputFormat、storagePath、downloadPath、handoffEnabled、outboxPath、records。phase 为 idle/starting/recording/paused/stopping；source 配置为 mic/system/all；outputFormat 为 webm/wav/ogg/m4a。records 为 {id,name,url,duration,source,size}，duration 是 HH:MM:SS 字符串，条目 source 是中文显示名，size 是字节。普通元数据同步不触发 resize。

命令包含 drag-moved、drag-cancel、notify、preferences、tab、reset-player、file-action。settings 的下载命令转发 float，由 float 必要时补充缓存失败的内存字节；文件系统 I/O 始终在主进程。删除只对本次已知缓存路径执行 unlink，成功后通知 float 释放 URL 和列表项，部分失败项目保留，不碰下载副本，不递归删除用户目录。

## 文件、配置与格式

preferences.json 位于 app.getPath('userData')，临时文件+rename 写入，位置保存防抖 300 ms。旧配置缺少新字段时保留原 source/autoOpen/position，补充默认格式和目录。目录不由普通 preferences 载荷直接修改，统一经 directory 校验和保存。

```json
{
  "source": "mic",
  "autoOpen": true,
  "outputFormat": "webm",
  "storagePath": "C:\\Users\\name\\AppData\\Roaming\\Float Record\\recordings",
  "downloadPath": "C:\\Users\\name\\Downloads",
  "handoffEnabled": false,
  "outboxPath": "",
  "position": { "x": 32, "y": 32 }
}
```

storagePath 默认 userData/recordings，downloadPath 默认系统 downloads。目录必须为存在、可写的绝对目录，验证通过独立临时探针文件，不创建手输错误目录。原生对话框可创建目录，取消不改变配置，校验期间启动录音会拒绝保存。改变缓存目录只影响后续文件，已有 RecordStore 条目保持原路径。

缓存文件名为 id + '_' + HJ_日期_时间.真实扩展名，ID/名称严格验证，wx 创建，写入后 sync，避免覆盖及路径穿越。下载用独占创建/复制，遇到同名加序号。缓存失败保留内存 Blob，可下载 fallback；失败时不误报成功。选中集合不持久化。

WebM/Ogg/M4A 由 MediaRecorder.isTypeSupported 决定，只有可用选项出现在设置中。WAV 捕获时选择受支持的原生音频容器，结束后 decodeAudioData 得到 PCM，再写入 RIFF fmt/data、16-bit little-endian、通道交错采样。没有改扩展名冒充编码；解码失败回退到真实原始格式并提示。长录音的解码/转换需要完整内存，后续大量或连续录音应考虑流式编码与分段持久化。

## 可选外部交接与保留边界

handoffEnabled 默认 false，outboxPath 默认空；仅设置页显式启用，不向 DSH 提供录音控制。目录配置与开关使用单独受信 IPC，普通 savePreferences 不接受外部交接字段，录音中拒绝变更。任务面板独立于录音文件交接。

completeRecording 先等待原 RecordingStore.save 的音频写入、sync、close；保存失败不走发布。之后从同一写入字节和已关闭文件大小建立真实参数与 SHA-256，写同目录唯一 tmp、sync、close 后 rename 为 <recordingId>.completed.json。清单保持磁盘可读，不依赖 session records Map；首轮只将已验证 PCM16 WAV 标为 consumer.supported=true。转换失败回退时仍会发布原始容器的 unsupported 清单；compressed 参数未知明确 null。

handoff 为 disabled/published/failed，独立于音频保存 ok。音频成功但 outbox 失败不会返回缓存失败或删除录音；记录 HANDOFF_PUBLISH_FAILED 并提示。无自动重试/ACK/后台平台，崩溃在音频与清单之间的窗口需人工恢复。关闭开关不删历史，不回补既有录音。用户显式删除原缓存仍保持原行为，可能使清单引用失效，消费者需要诊断。确切协议、示例、限制与 DSH 待做工作见 DSH_HANDOFF.md。

## 权限与运行时

仅可信 float 主页面在 starting/recording/paused 可请求 audio，display-capture 仅 system/all 的 starting；loopback handler 获取源后再次检查生命周期。相机、settings 捕获及其他权限默认拒绝。保留 sandbox、contextIsolation、nodeIntegration:false、导航/新窗口拦截和本地资源 CSP，禁止网络连接。Windows 隐私策略不被程序更改。

运行时需继续在普通用户应用目录按字节重建并校验哈希，避免工作区 Low Mandatory Label；禁止以关闭 Chromium 沙箱来代替。GUI 启动器按源码+Logo 指纹生成版本文件，保留旧启动器以便回退，快捷方式在目标机器生成，不能跨机器原样复制其绝对路径。GUI/Node/Electron 输出分别写入本机日志，不要求管理员权限。

## 验证、备份和维护

npm run quality 统一运行语法树纪律检查、Prettier、零警告 ESLint、自动发现源码的语法检查及全部单元测试。窗口改动用 desktop:smoke，音频/文件改动用 desktop:audio-smoke，视觉改动用 desktop:visual-smoke（隐藏原生窗口截图）。audio-smoke 明确使用 Chromium 合成麦克风与独立临时文件夹，不采集真实音源、不修改真实偏好；测试结束清理其临时目录，保留诊断截图。

新增 desktop:instance-smoke（独立临时 profile + 隐藏实际 main，验证单实例唤起），desktop:handoff-smoke（合成音源 + 临时音频/outbox，验证真实 WAV/转换失败回退、关闭交接、丢失目录、保存失败）。代码/自动化已完成，真实 DSH 接收和 Voice/Agent 链路尚未联调，不能以启动快捷方式冒充文件交付。

原工作区记录的完整副本 archive/Float_Record/2026-10-22_before-PRD 未收入独立仓库，本次拆分未验证其可用性。原记录包含程序、依赖、资源和 BACKUP_MANIFEST.json。取得并核对备份后，恢复到其他路径需重建快捷方式；本机偏好快照另存。备份不替代真实音频和系统权限备份。

原工作区另记录 2026-10-28 结构整理前的源码快照 archive/Float_Record/2026-10-28_before-cleanup，未收入独立仓库。该历史快照记录包含源码、资源、锁文件和哈希清单，不含依赖目录、诊断、真实录音或用户配置；恢复条件及剩余产品限制见 TECH_DEBT.md。DSH_HANDOFF.md 协议及已有启动入口保持不变。

每轮追加 CHANGELOG.md/TEST_LOG.md，接口变更同时维护本文和 USER_GUIDE.md；PRD 真值记录行为，原人工通过标记保留，新实现只标 [o]。物理鼠标手感、混合 DPI 多屏、系统音频和长录音仍需人工设备验收。

## 桌面任务面板

任务口述以左上环显式启动。录音快照新增可选 purpose，默认普通录音，当前采集期间冻结。口述固定麦克风，宿主在同一个 AudioContext 上为 MediaRecorder 和 16 kHz 单声道 PCM 分流。仅可信 float 页的口述阶段可打开百炼流与发送 PCM。每段以 UUID 关联；暂停先断开音频支路再收尾，恢复开启新段。开始口述时绑定当时草稿页展示并绑定的 UUID，其他情况使用本次口述 UUID。整个录音及其暂停段共享该绑定。面板实时叠加临时字幕，结束时主进程把本次文字追加一次；草稿保存携带最近口述版本，过期快照不能覆盖定稿。转写中断时保留已收文字，原始录音继续走本地缓存。任务口述音频不发布会议 outbox。

主进程持有唯一任务窗口，使用宿主窗口工厂和独立的本地 task-panel.html。左侧环触发 openTasks(drafts 或 activity)。仅任务页主 frame 可读写草稿、选工作目录或查询会话。查询只调用本机 Codex App Server 的 initialize、thread/list 或 thread/read，不启动执行轮次。

taskLibrary 返回草稿与可用的原型最近回执。saveTask 以草稿 UUID 保存正文、工作区、目标类型和已核对的会话摘要，重复保存替换同一份。主进程是 task-drafts.json 的唯一写者，按 schema 版本读取并原子替换。原型用户资料目录中的 drafts.json 只读，第一次在任务面板保存后由宿主保管该稿的独立版本。taskWorkspace 打开系统文件夹选择器；取消保留原选择。taskThreads 使用工作区、查询词和分页游标返回候选或目录不符提示。各调用返回 {ok, ...} 或 {ok:false, code, error}。选择新会话仅记录下次投递意图。

taskWorkspace({list:true}) 从本机 Codex 桌面项目配置读取名称和根目录。列表在任务窗口预载并缓存，刷新时重读，手动浏览继续使用系统选择器。schema 1 草稿可选 title 用于显示，留空时使用正文首行。发布、删除由主进程创建独立模态确认窗，确认窗只可读取本次摘要和答复，关闭按取消处理。

deleteTask({id, title}) 由主进程确认删除，取消时返回 canceled。确认后原子移除本地草稿，并在 schema 1 的可选 deletedDraftIds 中记录 UUID。读取旧稿和保存迟到的编辑时均检查该记录。正在口述的草稿须先结束口述。删除保留录音和最近执行回执。

taskThreads({cwd, index:true}) 通过同一个临时 Codex 进程分批读取该工作区的全部会话摘要。任务窗口按工作区在内存中保留索引，预加载和前台搜索共享请求。搜索标题和列表翻页使用该索引，未收录的完整 ID 仍可按原接口核对。手动刷新重新读取当前工作区。

focusTask(id 或 null) 表示面板显式选稿或解除选择，收起窗口时清空。organizeTask 只返回指定正文的整理结果。publishTask 核对已保存的草稿版本与目标，经宿主确认后按目标类型投递；任务面板可从 taskLibrary 获取最近一次投递状态及回复。

草稿整理、输入整理和项目文档使用统一应用内服务配置，默认 DeepSeek 官方接口，也可在服务配置对话框选择 OpenAI 兼容中转站。主进程读取已解密的配置快照，不自动读取 API Key 环境变量。中转站使用 HTTPS 基址、密钥和模型，保留服务商要求的版本前缀（如 `/v1`），程序在其后追加 `/chat/completions`，拒绝重定向。

新建及未被占用的会话使用只读 exec。已有会话的 exec resume 在轮次开始前明确拒绝第二个写入者（THREAD_BUSY）时，才转到实验性 thread/queue/add。确认框预先说明原会话可能有代码写入权限。发送前复核工作区与 ID，入队响应必须回显同一 clientUserMessageId 及完整正文；进程异常或回执丢失后不自动重投。

主进程保存最近一次投递的消息 ID、队列 ID 和可用的轮次 ID。回执从发送前的 rollout 末尾开始只读，按 UserMessage.client_id 绑定 turn_id，再按同轮 task_complete / turn_aborted 核对终态。文件不可用时按 thread/turns/list 分页核对结构化消息和最终回复；旁观进程投影出的 interrupted 不能单独确认中断。排队或执行跨宿主重启时按已有入队凭据提示核对原记录。
