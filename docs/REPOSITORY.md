# 独立仓库与源码来源

## 仓库边界

仓库地址：[hxblue/Float_Record](https://github.com/hxblue/Float_Record)，初始可见性为私有。
仓库根目录就是 Float Record 项目根目录，可直接运行现有 npm 命令。
本地目录继续使用 `E:\CodeProject\codex_project\Float_Record`。

本仓库只包含 Float Record 的源码、资源、锁文件、工程规则、文档和测试。
原总仓库的 Hub、Console、DSH 插件及汇报材料未导入。
当前工作分支已移植轻声台的项目录音归档、分段转写与文档版本核心逻辑，并接入同一 Electron 应用的工作台。首阶段范围与未迁移能力见 [整合记录](VOICE_DESK_INTEGRATION.md)。轻声台原目录、依赖、模型和用户数据保持原样。
依赖、编译缓存、诊断、机器专用快捷方式以及用户录音、配置和密钥不进入版本库。

## 提取基线

- 原仓库：[Qiu-zip/HJ-Agent-autoloop](https://github.com/Qiu-zip/HJ-Agent-autoloop)。
- 原子目录：`Float_Record/`。
- 原提交：`b9082ced5f9a09c52062db53b5c87b2b8a692798`。
- 方法：在临时检出中使用 `git subtree split`，仅保留该子目录的历史，移至新仓库根目录。
- 提取后提交：`99381036f9f62820a2591edc91e2171dbcb5debe`，包含两条相关提交。
- 提取后的根文件树与原提交中的子目录文件树一致：`8660dc673d5992472b8bd32c28e937cd1672519c`。

路径重写会改变提交 ID，提交作者、提交说明和该子项目的修改历史保留。
原仓库和既有远端分支没有被本次拆分改写或删除。

## 分支与本地差异

`main` 保存未经本地适配的提取基线。
当前工作分支 `codex/integrate-voice-desk` 从该基线建立，分别提交原有本地适配和独立仓库维护。
没有向 `main` 合并；后续整合继续在工作分支进行。

拆分前，本地相对上游有八个已存在文件不同，并另有本地 `TEST_LOG.md`。
这些内容先以独立提交 `4170622` 保存，包含公司中转站适配、Codex 调度兼容和相关测试、文档。
本次拆分没有新增识别、录音或外部交接行为。

重新克隆后，需要查看本地适配和拆分维护版本时，切换到 `codex/integrate-voice-desk`。
不要直接拉取原总仓库的 `main` 到这个独立项目；后续上游同步需要先重新提取子目录并审阅差异。

## 本机文件与历史备份

拆分前的源码、快捷方式及 SHA-256 清单保存在本机临时目录
`C:\Users\LENOVO\AppData\Local\Temp\float-record-extract-275078ed8be14ffd81e13e1defb88f87`。
临时备份不进入版本库，可能被系统清理，不能代替用户数据备份。
接入 Git 元数据后，拆分前的 141 个文件逐一核对，内容未被覆盖。

本次没有移动或清理现有依赖、快捷方式、用户数据或 `D:\software\WhisPrompt`。
历史文档中的旧工作区 archive 路径未随仓库迁入，详见 [技术债记录](TECH_DEBT.md#回退)。
验证结果见 [测试记录](../TEST_LOG.md)，设备和外部宿主验收继续单独记录。
