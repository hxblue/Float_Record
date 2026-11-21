# Float Record → DSH 本地文件交付协议 v1

协议版本：`1.0`。更新日期：2026-10-23（Asia/Shanghai）。范围仅为 **Float Record 生产文件与完成清单**，不代表 DSH 已接收、Voice 已转写或 Agent 已处理。

## 1. 分工与当前交付状态

- Float Record：独立悬浮窗、录音、格式转换、音频落盘、可选 outbox 完成通知。
- DSH 消费者：扫描 outbox、校验与去重、识别支持的实际格式，然后自行调用 Voice、展示结果及交给 Agent。
- Voice：由 DSH 调用的文件转写能力。本项目不调用 Voice，不修改 Voice 或 DSH 插件。
- **代码实现：完成。自动测试：通过，详见 TEST_LOG.md。真实 DSH/Voice 宿主联调：尚未进行。** 当前 DSH 端仍需按本文适配，打开启动快捷方式不等于收到文件通知。

不提供 HTTP/公网监听、外部启停录音、热键控制、插件执行、Agent 消息发送、任意文件读取接口或任意命令执行接口。左侧三个预留按钮保持原状。

## 2. 外部程序启动 / 唤起入口

### 受支持入口

由外部程序以**当前普通用户**执行已安装 Node.js，参数为项目内 `desktop/launch.cjs` 的绝对路径及可选 `--background`：

```powershell
& 'C:\Program Files\nodejs\node.exe' 'D:\Agent\AI-General architecture\Float_Record\desktop\launch.cjs' --background
```

路径是当前工作区示例，部署时由用户配置 `floatRecordRoot` 和 `nodeExecutable`，不能写死用户名或将不可信文本拼成 shell 命令。需预先安装依赖（项目内 `npm ci`），首次运行会校验并部署正常权限的 Electron 运行时。**不要直接启动工作区 node_modules 下的 Electron，不要 require 本项目 Electron main 到 DSH。**

外部 Node 程序可使用如下启动形式；这是消费者参考代码，本项目没有在 DSH 中实现它：

```javascript
const { spawn } = require('node:child_process');
const path = require('node:path');
// nodeExecutable / floatRecordRoot 来自用户批准的本机部署配置。
const child = spawn(nodeExecutable, [path.join(floatRecordRoot, 'desktop', 'launch.cjs'), '--background'], {
  cwd: floatRecordRoot,
  shell: false,
  windowsHide: true,
  detached: true,
  stdio: 'ignore',
});
child.once('error', error => reportLaunchFailure(error.message));
child.unref();
```

调用方为 Electron 应用时，`process.execPath` 通常不是独立 Node.js，不能不经确认就拿来替代 `nodeExecutable`。Windows 宿主应选择不创建控制台的进程选项。已有的项目/桌面 `.lnk` 仍是受支持的人工 GUI 入口，但不提供文件完成回执。

### 单实例与返回含义

同一用户及同一应用配置目录使用 Electron 单实例锁；重复启动向既有实例发送唤起通知，显示/置顶已有悬浮窗，**不会重置或启停当前录音**。未取锁的进程不进入窗口初始化。已用隐藏原生窗口、独立临时 profile 验证第二次启动只有一个窗口。

首次启动的 launcher 进程通常在整个应用运行期存活；不要等待其退出才开始监听 outbox。启动成功、进程退出码 0、单实例唤起都不是录音完成，也不是消费者收件确认。本轮没有新增 ready/控制服务器；文件完成只以下述正式 JSON 为准。

## 3. 用户显式启用与配置

独立录音默认不交接：`handoffEnabled: false`、`outboxPath: ""`。在设置页：

1. 原有存储目录仍决定音频文件位置；建议将输出格式设为 **WAV**，本程序输出 PCM16。
2. 在“外部文件交接（DSH）”选择已存在且可写的**本机 outbox 目录**，也可手动输入绝对路径后校验。
3. 显式打开交接开关。目录错误会阻止启用，并显示原因；不会偷偷更改输出格式。
4. 将同一个 outbox 路径配置给 DSH 消费者。没有运行中的 DSH 也可以正常产出清单，供其稍后扫描。

新字段保存在本项目 `app.getPath('userData')/preferences.json`，旧配置缺字段时默认关闭：

```json
{
  "handoffEnabled": false,
  "outboxPath": "D:\\FloatRecord\\outbox"
}
```

这是原配置的字段增补，不是整个配置文件。只在 idle 时通过本地受信设置页修改；不接受外部命令行启用/切换目录。手输路径不自动创建，文件夹选择器可以由用户创建。v1 不支持 UNC/网络共享路径；请使用本机文件系统，不将云同步目录或网络盘当成已验证的原子发布介质。

关闭交接只影响后续完成的录音：原有独立录音、存储、试听、下载和删除操作继续；已有音频和清单不因关闭而删除，不回补关闭期间的录音。变更 outbox 只影响后续清单，旧目录需要消费者继续处理。

## 4. 发布顺序与文件约定

文件名：`<recordingId>.completed.json`。UTF-8、无 BOM、一个文件一个完整 JSON 对象；消费者只读取此后缀，忽略所有 `.tmp` 和 `.publish.lock` 文件。

发布顺序严格为：

1. 停止 MediaRecorder，等待所选格式转换完成；转换失败可以保留原始容器。
2. 音频以独占 `wx` 创建，写完、`sync()`、关闭句柄；此时才产生 `completedAt` 和已保存路径。
3. 重新检查音频文件类型/大小，从写入的字节解析实际格式及可可靠取得的音频参数，计算 SHA-256。
4. 在 outbox 同目录创建唯一隐藏 `.tmp`，写完整 JSON、`sync()`、关闭 JSON 句柄。
5. 同目录 `rename` 为正式 `<recordingId>.completed.json`；正式名称出现才表示文件交付完成。

音频文件名含稳定 UUID 录音 ID，因此同秒多次录音也不覆盖。清单按 ID 独占发布并检查历史内容；相同内容的内部重复发布复用原清单，不同内容拒绝覆盖。正常录音保存每次分配新 ID。正式清单和已落盘音频不依赖内存 Blob URL，应用重启不会清除，消费者可以晚启动读取。

这是本机文件的**原子可见性**约定，不是带 ACK 的消息队列、跨文件事务或断电零丢失保证。若进程在保存音频后、正式 rename 前崩溃，可能只有音频或 `.tmp/.lock` 残留；没有正式清单就不能当作已交付。v1 不自动扫描补发、重试或清理残留；用户可从存储目录找回音频，按消费者自身的人工导入流程处理。

## 5. 正式 JSON 示例与字段

以下为 **1 秒、16 kHz、单声道 PCM16 静音 WAV** 的示例，`audio.byteLength` 和 `sha256` 与本项目编码器生成的合成字节对应。路径、ID、时间是示例，不是本机已有文件。完整样例另存于 [examples/recording.completed.v1.json](examples/recording.completed.v1.json)。

```json
{
  "protocolVersion": "1.0",
  "eventType": "recording.completed",
  "recordingId": "5de776de-83ac-4ca5-92f0-c71d6d7c25bb",
  "completedAt": "2026-10-23T10:00:00.000Z",
  "audio": {
    "path": "D:\\FloatRecord\\recordings\\5de776de-83ac-4ca5-92f0-c71d6d7c25bb_HJ_20261023_180000.wav",
    "byteLength": 32044,
    "container": "wav",
    "codec": "pcm_s16le",
    "durationMs": 1000,
    "sampleRateHz": 16000,
    "channels": 1,
    "bitsPerSample": 16,
    "sha256": "643f8a8dc8bd9c19225afffad2becfec5426180b3749cb208abdf1a6c8354efc"
  },
  "output": {
    "requestedFormat": "wav",
    "fallbackOccurred": false,
    "conversionError": null
  },
  "consumer": {
    "profile": "pcm-wav-v1",
    "supported": true,
    "reason": null
  }
}
```

| 字段 | v1 约定 |
| --- | --- |
| protocolVersion | 必须为字符串 `1.0`；不支持的主版本不处理。程序版本与协议版本独立。 |
| eventType | 必须为 `recording.completed`；表示文件保存成功，不表示转写成功或 DSH 已读取。 |
| recordingId | 不透明、稳定且唯一的录音 ID，当前生产为 UUID；清单文件名前缀必须与字段一致。重复扫描/重启以此去重，不按时间或文件名去重。 |
| completedAt | 音频转换及保存成功、音频句柄关闭后的 UTC ISO 8601 时间（带 `Z`），不是用户点击停止的时间；非单调时钟，不用来判断身份或严格排序。 |
| audio.path | 最终已保存音频的绝对文件路径，非 URL、非 Blob、非临时下载地址；修改存储设置后旧清单仍保留原路径。 |
| audio.byteLength | 已关闭音频文件的字节数，正整数。 |
| audio.container | 字节头确认的 `wav / webm / ogg / mp4`，无法识别为 `unknown`。界面 M4A 的实际容器记录为 `mp4`，不冒充 wav。 |
| audio.codec | 已可靠解析的编码，如 `pcm_s16le`、`pcm_u8`、`pcm_s24le`、`pcm_s32le` 或 `opus`；无法可靠取得时为 `null`。当前 WebM/MP4 不解码推测编码，填 null。 |
| audio.durationMs | 毫秒，可为小数；PCM WAV 由 data 字节/每帧字节/采样率计算，不用 UI 的取整计时；其他当前为 null。 |
| audio.sampleRateHz | 采样率，Hz，正整数；无法取得为 null。 |
| audio.channels | 声道数，正整数；无法取得为 null。 |
| audio.bitsPerSample | PCM 位深，整数；无法取得为 null。 |
| audio.sha256 | 音频内容 SHA-256、小写 64 位十六进制；消费者用来验证内容，不能作为身份认证凭据。 |
| output.requestedFormat | 用户录制时的预期 `webm / wav / ogg / m4a`，**不能据此判断实际格式**。 |
| output.fallbackOccurred | 请求 WAV 但实际不是已验证 PCM16 WAV 时为 true；正常 WAV 为 false。 |
| output.conversionError | 已知 WAV 转换失败为 `WAV_CONVERSION_FAILED`，否则 null；原始音频仍可保存并产生不支持格式清单。 |
| consumer.profile | 首轮固定 `pcm-wav-v1`。 |
| consumer.supported | 仅 `container=wav` 且 `codec=pcm_s16le` 且 PCM 头一致时为 true。本版采用保守的 PCM16 范围。 |
| consumer.reason | 不支持格式为 `unsupported_actual_format`，支持时为 null。 |

所有表中字段始终出现，未知音频参数显式 `null`，不猜采样率、时长或编码。扩展名和 requestedFormat 不参与实际格式认定。压缩原始录音可能成功保存并发布 `supported:false` 的完成事件；消费者必须报告“已收件但实际格式不支持”，不能调用只接 PCM WAV 的转写链路。

例如 WAV 解码失败、原始 WebM 保存成功时：`audio.container="webm"`、`audio.codec=null`、时长/采样率/声道均 null、`output.requestedFormat="wav"`、`output.fallbackOccurred=true`、`output.conversionError="WAV_CONVERSION_FAILED"`、`consumer.supported=false`。**如果原始录音也保存失败，则不发布任何完成清单。**

## 6. 消费者读取、去重与安全

建议消费者算法：

1. 启动时全量扫描所配目录的 `<id>.completed.json`；可用目录监听唤醒扫描，但仍需启动/周期补扫，不依赖一次文件通知或进程启动时机。
2. 解析 JSON，检查版本、事件、ID 与文件名一致、必需字段、绝对路径与允许目录。忽略临时和锁文件；无效清单单独记录错误，不执行其内容。
3. 使用消费者持久账本按 recordingId 判断已处理状态。检查实际文件存在、字节数、SHA-256 和 WAV 头；首轮仅接受上述 PCM16 WAV 条件。识别为不支持的格式应留有可诊断状态，不当作转写成功。
4. 将文件交给消费者自己的 Voice 调用流程。消费者确认工作已持久接管或转写成功后，再按其恢复策略记账；不要在刚读到文件时就写“转写成功”。消费者重启时载入同一账本，避免重复提交。需要的 retry/jobId 由 DSH 管理，本文不为 DSH 宣称 exactly-once。

没有 ACK、producer 自动重试或读后删除。消费者不得默认删除清单或源音频；Float Record 不自动清理历史清单/音频。**用户在现有文件页显式“删除”仍会删除该条缓存**，但不会删除已发布清单或下载副本；这会使清单引用缺失，需记录“源文件已被用户删除/移动”。在 DSH 完成处理之前不要删除/移动音频。将交接开启状态关掉不会抹掉历史。

清单只用于同一普通用户下、受信本机程序之间的数据交接，不具备签名认证。消费者要把 outbox 配置为受信本地目录，不执行 JSON 中的命令（协议也没有 command 字段），不因字段路径而允许任意读盘或网络请求；限制文件允许目录、大小与受支持音频解析是 DSH 的消费端职责。不要将消费者输入反向送入本项目内部 preload 作为控制指令。

## 7. 失败语义、日志和验收

| 结果 | 本项目行为 |
| --- | --- |
| 转换及音频保存成功，发布成功 | 返回 `{ok:true,handoff:{status:"published",manifestPath}}`，正式清单存在；日志 `HANDOFF_PUBLISHED`。仍不代表 DSH 收件。 |
| WAV 转换失败，原容器保存成功 | 保留原录音、提示转换失败；正式清单如实标 unsupported/fallback。 |
| 音频写入/sync/关闭失败 | 保存失败、不生成完成清单，内存录音可供用户另存；原保存失败提示。 |
| 音频保存成功，但 outbox 写入/同步/关闭/rename 失败 | 返回音频保存成功及 `handoff.status="failed"`；提示“录音已保存，但外部交接失败”，日志 `HANDOFF_PUBLISH_FAILED recordingId=...`。保留音频，不假称已投递，不自动重试。 |
| outbox 配置错误 | 启用或修改目录被拒绝并显示原因；已启用配置在重启后失效会记录 `HANDOFF_CONFIG_INVALID`，后续录音保存照常、交接单独报错。 |
| 交接关闭 | 返回 `handoff.status="disabled"`，不访问 outbox、不发布清单，独立录音正常；不回补、不删历史。 |

日志沿用 `%LOCALAPPDATA%/FloatRecord/logs/desktop.log`；终端开发启动会在终端打印。启动器错误另见 launcher.log。清单里的绝对路径可能是隐私信息，支持排查时不要上传日志或录音到不可信位置。

验证命令（都不自动启用真实麦克风）：

```powershell
npm run check
npm test
npm run desktop:instance-smoke
npm run desktop:handoff-smoke
```

- 单元/DOM：正常 PCM WAV、WAV 回退、保存/sync/close 失败、清单发布失败、目录错误、关闭交接、同 ID 去重与历史防覆盖。
- 新进程恢复：独立读取进程晚启动，重启加载持久去重账本；正式清单和音频仍可读取，临时残留不被读取。
- 原生集成：真实 Electron + Chromium **合成麦克风**，临时录音/outbox 路径；验证实际 WAV、实际转换失败回退、开关、丢失目录、保存失败和权限检查。测试临时目录会清理，这不是生产自动清理。
- 启动集成：隐藏窗口、独立临时 profile，实际 main 单实例锁；第二次启动只唤起原窗口，未修改用户真实实例或偏好。
- **真实宿主联调待做**：DSH 按本文监听/扫描、去重并调用真实 Voice。尚未验证真实 DSH 接收、真实 Voice 调用或 Agent 发送，本项目没有代做或宣称这些结果。
