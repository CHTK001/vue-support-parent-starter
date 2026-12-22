# 主机资产能力差距分析（2026-12-21）

> 范围：①「设备」页（本次改为树形 + 图标 + 三平台）；② 新增「任务计划」页签；③ 主机资产全部页签的缺口，重点 **Linux**。
> 对标：参考实现（System Informer 风格「Devices」树）＋ System Informer / Windows 任务计划程序能力面。

## 一、本次补齐了什么

### 1. 设备（`ArgusDevices.vue` + `GET /ms/system/devices`）
- 后端 `DeviceRowVO` 增加 `parentId`，前端按 `parentId` 组树（父级不在清单里的按顶层，环保护）。
- **Windows**：`Win32_PnPEntity` + 批量 `DEVPKEY_Device_Parent`（一次传全部 InstanceId，160 台约 2s；逐台需 50s+）。字段：名称/厂商/服务/类/枚举器/安装时间/状态/实例标识/父设备。
- **Linux**：`lspci -Dknn`（PCI；`[vvvv:dddd]`、`(rev xx)` 剥掉，`Kernel driver in use` → 服务，常见 PCI 厂商按 ID 映射）＋ `/sys/bus/usb/devices`（USB；产品/厂商/类码/驱动）＋ sysfs 拓扑定父（PCI 父总线号、USB 根集线器挂 PCI 控制器、端口链 `1-1.2 → 1-1 → usb1`）。
- **macOS**：`system_profiler -json` 七棵子树（USB / PCI / 显示 / 音频 / 网络 / 蓝牙 / 存储），按 `_items` 嵌套翻译父子。
- 前端：自绘树表（单滚动容器 + sticky 表头 + 固定 Grid 列宽）、展开/折叠（单节点、全部、右键）、筛选自动展开命中路径、16 类内联 SVG 设备图标（按 类/枚举器/名称 归类，`--argus-*` 令牌着色）、子设备计数徽标、详情「父设备 / 子设备 N 个」、窄容器右栏自动收起、手动刷新（无推送）。

### 2. 任务计划（新增，`ArgusSchedule.vue` + `GET /ms/system/scheduled-tasks`）
- **Windows**：`Get-ScheduledTask` 全量（本机 258 条）；触发器摘要（`Logon`、`Daily/1d@…` 等）、动作为 `Execute Arguments`；`Disabled` → 停用，其余（Ready/Running/Queued）→ 启用；不取下次/上次运行时间（原因见 §三）。
- **Linux**：systemd timers（`systemctl list-timers` + `systemctl show '*.timer'` 取调度 `OnCalendar/OnUnit…`、`ActiveState/UnitFileState`、激活的 service）＋ cron（`/etc/crontab`、`/etc/cron.d/*`、`/etc/cron.{hourly,daily,weekly,monthly}/*`、`crontab -l`、`crontab -l -u root`；系统文件带用户列、`@reboot/@daily…` 宏、跳过注释与环境行）。
- **macOS**：launchd（`/Library/LaunchDaemons`、`/Library/LaunchAgents`、`~/Library/LaunchAgents` 的 plist 经 `plutil -convert json` 解析；`ProgramArguments/Program`、`StartCalendarInterval`（对象或数组）、`StartInterval`、`RunAtLoad`、`KeepAlive`、`Disabled`）＋ `launchctl list` 装载状态（运行中 / 已加载 / 未加载）。
- 前端：Argus 同版式（顶栏、工具条、4 统计卡、6 列网格表、状态胶囊、详情栏、来源分布、右键、快捷键、窄容器适配、只读手动刷新）；`AssetsView` 接入 `scheduled-tasks` 页签（右键「主机画像 → 任务计划」、一次全部展开、深链）。

## 二、设备页还缺什么

| 平台 | 缺口 | 影响 / 说明 |
|---|---|---|
| 三平台 | **只读**：启用/禁用设备、卸载、更新驱动、驱动绑定/解绑、设备复位、禁用后「扫描硬件改动」均无写接口 | 参考实现偏查看；如需运维闭环要新增 SPI 写方法 + 管理员/提权校验 |
| 三平台 | 图标是前端按 `deviceClass/enumerator/name` 关键词猜的，后端没有稳定的设备类别码 | Linux 的类名是 lspci 英文原串、macOS 是 section 名；新类名可能落到通用图标。建议 `DeviceRowVO` 增 `category` 枚举 |
| 三平台 | 没有设备属性详情（资源 IRQ/IO/MEM、驱动版本/日期/供应商、固件版本、电源状态、位置信息） | 详情栏只有列表字段 + 实例标识 |
| Windows | `Win32_PnPEntity` 只含当前在线设备，**ghost / 未连接设备**没有；同一设备多实例只能按实例标识区分 | 参考 System Informer 可看非呈现设备 |
| Windows | 安装时间（InstallDate）多数为空；无下次/上次状态变化、无问题代码（ConfigManagerErrorCode）翻译 | 状态只有 OK/Error/Unknown |
| Linux | 只覆盖 **PCI + USB**：ACPI / platform / virtio-mmio / input / tty / block / drm / sound / bluetooth(hci) / rfkill / serial / GPIO 全部没有；纯虚拟设备（容器、VM 的 virtio 非 PCI）可能不出现 | 物理机 / 服务器上大量板载设备（如 ACPI 电源键、电池、GPIO、LED）看不到 |
| Linux | 厂商只靠 20 余个常见 PCI vendor ID 映射 + 名称关键词，**没读 `/usr/share/misc/pci.ids`**；大量小厂商为空 | 「厂商」列会有较多「—」 |
| Linux | 设备名/设备类是 lspci 英文原串，无中文；没有安装时间、运行状态、资源占用；块设备容量、网卡速率/驱动版本未带 | 与 Windows 列口径不对称（列仍按数据自适应显示） |
| Linux | 拓扑只到 PCI/USB 内部：USB 根集线器挂到了 PCI 控制器，但 **ACPI/platform 祖先链缺失**，PCI 根桥（`pci0000:00`）不呈现 | 树的根比 Windows 浅 |
| macOS | 未列 `/System/Library/LaunchDaemons` 对应级别之外的系统内置设备；`system_profiler` 未选 `SPCameraDataType/SPPrintersDataType/SPBluetoothDataType 的 BTM` 等；蓝牙 / 存储字段偏少 | 系统级内置设备列表不全 |
| Linux / macOS | 无「运行状态/启用状态」概念，状态列恒为「—」并计入「状态未知」 | 属真实口径，不伪造 |

## 三、任务计划还缺什么

| 平台 | 缺口 | 说明 |
|---|---|---|
| 三平台 | **只读**：启用/停用、立即运行、停止运行、新建、编辑、删除、查看执行历史/日志均未提供 | 当前只是清单 + 详情 |
| Windows | 下次 / 上次运行时间、上次结果（LastTaskResult）未取 | `Get-ScheduledTaskInfo` 对 258 条多花约 20s，且实测个别任务会让其管道输出冲坏 `ConvertTo-Json` 流（第 45 条 Description 处解析失败）；需改用 CIM 直查 `MSFT_ScheduledTask`/`Get-CimInstance` 或只对可见行按需取 |
| Windows | 触发器只压成类名摘要（`Logon@…`、`Daily/1d@…`、`Weekly@…`），丢失重复间隔细项、多触发器、条件/设置；隐藏任务标记、作者未展示 | 详情栏可加原始触发器 |
| Linux | systemd timer 的**下次/上次触发时间**未取（`list-timers` 的时间列没解析）；只覆盖 system 级，**`systemctl --user list-timers` 用户级定时器缺失**；`atq` 一次性队列、`/etc/anacrontab`、`/var/spool/cron/crontabs/*` 其他用户 crontab、`cron`/`crond` 服务本身是否运行均未采集 | 当前非 root 账号只能看当前用户与（若有权限）root 的 crontab |
| Linux | cron 行没有启用态（恒「状态未知」），无法识别被注释停用的任务；`/etc/cron.d` 文件名合法性/权限（须 0644、无点）不做校验提示 | |
| macOS | `/System/Library/LaunchDaemons`、`/System/Library/LaunchAgents` 系统自带作业未列；下一代登录项（SMAppService / BTM）未列；下次/上次运行时间未取；`launchctl list` 只给 PID/状态，不能区分 bootout 与 disabled | |
| 通用 | 无按任务筛选来源 / 运行身份的多选筛选（当前是关键词 + 状态两段） | 来源可在搜索框按 `|` 或来源分布查看 |

## 四、其它主机资产页签的 Linux 缺口（横向，按优先级）

### P0 —— 影响可用性
1. **防火墙只认 iptables-legacy**：`iptables -L -n --line-numbers`；主流新发行版默认 **nftables**（`nft list ruleset`）、firewalld、ufw。没有 `ip6tables`（IPv6 规则）、NAT 表、计数器/字节、规则持久化（`iptables-save` / `netfilter-persistent`）；写操作只用 `iptables -I/-R/-D`，**重启即丢**；无「启用/停用」维度（用 target 推导动作）。
2. **提权能力不透明**：非 root 账号时防火墙、内存条（dmidecode）、磁盘 SMART、部分进程模块/句柄/映射一律 `SectionUnavailableException`；缺少登录前的「能力探测」汇总与免密 sudo / sudoers 引导（界面只能逐块弹失败）。
3. **systemd 缺失场景（容器 / WSL / Alpine / OpenRC）**：服务、启动项、任务计划都按 systemd 假设；无 OpenRC（`rc-service`/`rc-update`）、SysV 为主时的降级分支；Alpine 无 bash 时的 shell 兼容也存在风险（本轮新增脚本只用了 POSIX sh + 常见工具，较保守，但 `readlink -f`、`systemctl` 不可用时会降级为空）。
4. **设备覆盖过窄**：见 §二（只 PCI + USB）。

### P1 —— 体验/口径对齐
5. **启动项**：只有 systemd 服务 + `/etc/init.d` 脚本；缺 XDG autostart（`/etc/xdg/autostart`、`~/.config/autostart`）、`/etc/rc.local`、profile 启动脚本、用户级 systemd（`--user`）；init.d 的启用态恒为空（无三态）。cron 已由「任务计划」页承接。
6. **服务**：system 级 systemd 单元可启停；缺 `--user` 单元、timer/socket/path 单元、单元描述/加载状态/启动时间/日志（journalctl 尾部）、`daemon-reload`/屏蔽（mask）操作。
7. **进程**：ps 字段有限；「句柄数」在 Linux 无对应概念（恒「—」）；每进程 IO/GPU/网络/线程依赖 `/proc/<pid>` 权限；缺 cgroup / 容器 / namespace 归属、文件描述符详情、OOM 分数；非 root 时模块/映射不可见（已如实降级）。
8. **连接**：依赖 `ss`/`netstat`，缺容器端口映射、UDP 状态维度少、进程 ↔ socket inode 关联在无权限时缺失；没有防火墙联动（一键封禁）。
9. **磁盘 / 挂载**：`/proc/diskstats` + `df` 为主；缺 SMART（smartctl 权限）、NVMe 温度/寿命、LVM / ZFS / Btrfs 子卷与快照、配额、挂载选项编辑、`/etc/fstab` 校验写回。
10. **网络**：ip / NetworkManager 读取为主；缺 netplan / ifupdown / network-scripts 写回等价、`ethtool` 速率/双工、bond/bridge/vlan 拓扑、DNS 缓存状态。
11. **系统配置**：sysctl / limits.d / env 可读；缺 systemd unit drop-in、内核模块持久化（`/etc/modules-load.d`）、SELinux / AppArmor 状态与切换、审计规则；`setEnvVar/deleteEnvVar` 在 Linux 走的是 shell profile 而非 systemd 环境（已在各平台注释说明）。
12. **硬件画像**：传感器依赖 lm-sensors（未安装即空）、内存条需 root dmidecode、GPU 依赖 nvidia-smi/DRM（无统一源）、电池按 `/sys/class/power_supply`、disk-io 权限不足时回落为空。
13. **任务计划**：见 §三（systemd `--user`、`atq`、anacron、其他用户 crontab、cron 服务态、timer 下次/上次时间、写操作）。

### P2 —— 增强
14. 设备/任务计划/防火墙/启动项统一接入「搜索 `|` 多关键字 + 状态/来源筛选 + 排序」的风格已对齐，但**来源筛选**目前只有任务计划的状态分段（来源靠搜索），可加来源下拉。
15. 各页均只**手动刷新**（符合用户口径：不订阅 SSE、无定时器）；设备/任务计划/防火墙的更新时间只在页内展示，未做「距上次刷新多久」的自动老化提示。
16. Linux 端硬件/驱动名称本地化（lspci/pci.ids 中文表）缺失。

## 五、建议优先级

1. **P0**：Linux 防火墙 nftables 读取与兼容探测；Linux 设备纳入 ACPI/platform/块/DRM/输入子系统并读 `pci.ids` 补厂商；任务计划补 systemd `--user`、timer 下次/上次时间、全用户 crontab。
2. **P1**：设备/任务计划写操作（启停、立即运行、删除）；启动项 XDG autostart 与用户级单元；服务 timer/socket 单元与日志；SMART/NVMe 与提权能力探测。
3. **P2**：统一类别码（后端 `category`）替代前端图标猜测；设备资源/驱动版本详情；来源筛选；本地化。

## 五之二、真机 Linux 验证（192.168.200.200，Ubuntu 26.04 LTS / 内核 7.0.0-48-generic，QEMU 虚拟机）

2026-12-21 通过 200.200 的 Docker Engine API（`:2375`）起一次性特权容器 `nsenter -t 1 -m -u -i -n -p` 在宿主机命名空间执行三组采集原命令，输出交给 `PosixHostOperations` 真实解析器（`temp/fw-accept/java/.../LinuxRealProbe.java`，14/14）：

- **设备**：`lspci -Dknn` 15 台 PCI（Intel 440FX/PIIX3/PIIX4、Cirrus Logic GD 5446、Red Hat QEMU PCI-PCI bridge ×2、Virtio net/SCSI/console/block/balloon、Intel EHCI USB2、NEC uPD720200 USB3）+ `/sys/bus/usb/devices` 6 台 USB（usb1~usb4 根集线器分别挂到 3 台 PCI USB 控制器：`0000:00:07.0`/`0000:00:01.2`/`0000:00:08.0`；QEMU USB Hub、QEMU USB Tablet 挂到 `usb2`），共 **21 台 / 15 顶层 / 最长 3 层**（PCI USB 控制器 → UHCI Host Controller → QEMU USB Tablet）。字段：厂商 21/21、驱动服务 17/21、类 13 种、枚举器 2 种。真机暴露并已修两处：① 厂商映射缺 Cirrus Logic（1013）、NEC（1033）等 → 补 10 个 PCI vendor ID + 名称识别（Cirrus Logic/NEC/ASMedia/JMicron/Silicon Image/Renesas/Promise），修后厂商 21/21；② USB `bDeviceClass=00` 原显示「USB 00」→ 改为 `Interface-defined`。该机是 QEMU 虚机、所有 PCI 设备直挂 `pci0000:00` 无 PCI 桥，所以 **PCI 父子链（桥后设备）在真机上没被触发**，仍只有样本测试覆盖；ACPI/platform/块/DRM 等缺口同 §二未变。
- **系统事件**：`journalctl -n 300 --no-pager -o json` 成功，300 条全为 `journald` 通道，时间/来源/消息 **300/300/300** 齐全，级别 error 11、info 289（无 critical/warning）；sample：docker scope / containerd shim / networkd-dispatcher WARNING 等真实条目。说明：本次以 root 在宿主机命名空间执行；非 root 账号读 journal 仍需 systemd-journal 组或 sudo（平台说明已写明）。
- **任务计划**：**28 条** = systemd 定时器 16（`systemctl list-timers --all --no-legend` + `systemctl show -p … -- '*.timer'`，全部 `ActiveState=active`、`UnitFileState=enabled` → 启用 16；调度如 `OnCalendar=*-*-* 00:00:00`、`OnCalendar=*-*-* 06,18:00:00`、`OnBootUSec=15min`、`OnCalendar=*-*-* *:00/10:00`，动作取 list-timers 行尾激活的 `.service`）+ cron 12（`/etc/crontab` 4 条带 `root` 用户列、`/etc/cron.d/e2scrub_all` 2 条、`/etc/cron.daily/*` 5 个脚本→`@daily`、`/etc/cron.weekly/man-db` 1 个→`@weekly`；含 `anacron` 守卫复合语句、`crontab -l`/`crontab -l -u root` 输出为空时无多余行）。统计 启用 16 / 停用 0 / 状态未知 12（cron 无启用概念，符合预期）。
- 真机数据经 `temp/fw-accept/probe-linux-real.mjs`（mock 后端返回上述真实解析结果、宿主平台标 LINUX）在浏览器渲染验证 **38/38**：设备页 Linux 徽标、顶层 15 → 展开全部 21 行（15/4/2 三层，QEMU USB Hub/Tablet 在 Host Controller 下）、图标（Cirrus Logic GD 5446 显示图标 3 段 / Virtio network 网络图标 5 段 is-net / Virtio block 磁盘图标 5 段 is-io / EHCI Host Controller USB 图标 8 段 is-io）、QEMU USB Tablet 详情「父设备 UHCI Host Controller」+ 实例标识 `USB/2-2`、静置 6.5s 不请求；事件页 300 行、统计 300/11/0/289、通道 `journald（300）`、时间列不截断（152px，128=128）、错误级别筛选 11 条、详情；任务页 28 行、统计 28/16/0/12、来源 5 种（systemd 定时器/crontab 文件/cron.d/cron.daily/cron.weekly）、`logrotate.timer` 状态「活动中」、`crontab #19` 触发 `17 * * * *` 状态「—」用户 root、搜索 `logrotate` 命中 2 条、详情；明暗截图 `temp/fw-accept/shots/LX1~LX11`。

## 五之三、操作 SPI 缺口修复（2026-12-21）

对 `HostOperations` 全部写操作逐方法核对（Windows / Posix / macOS 三实现）：防火墙增删改查、进程结束/挂起恢复/重启/优先级/亲和（Win+Linux）、服务启停、环境变量、网络配置（Linux nmcli / macOS networksetup）、挂载卸载（Linux）、释放已删除文件（Linux）、系统配置、启动项启停（Win+Linux）均有真实实现；本轮修复两处 macOS 缺口：

1. **macOS 启动项（`MacHostOperations.startupItems()` / `setStartupEnabled()`）**：原来未重写，继承 Posix 的 `systemctl list-unit-files` + `/etc/init.d`，macOS 两者皆无 → 启动项恒为空、启停对 macOS 无意义。现按 launchd 实现：列 `/Library/LaunchDaemons/*.plist`、`/Library/LaunchAgents/*.plist`、`~/Library/LaunchAgents/*.plist`（`plutil -convert json -o -` 解析 Label/ProgramArguments/Program/Disabled；缺 Label 用文件名去 `.plist`；损坏 plist 跳过；`/System/Library` 内置作业不列），名称=Label、命令=ProgramArguments 拼接或 Program、来源=`launchd 作业`、作用域按目录分 system / user、位置=plist 路径；`enabled` 优先取 `launchctl print-disabled system|gui/$(id -u)` 的禁用覆盖（`"label" => true` 为禁用），其次 plist `Disabled` 键，都没有=默认启用。启停走 `launchctl enable|disable system/<label>` 或 `gui/$(id -u)/<label>`（按 location 判域：`/LaunchDaemons/`→system，否则 gui），写后用 `launchctl print-disabled <domain>` 回读禁用覆盖确认：启用=无记录或 false，禁用=true；文案如实说明「禁用只写持久化禁用记录，已运行实例需重新登录或 bootout 才停止」。标签白名单 `^[A-Za-z0-9_.\-]+$` 防注入。
2. **macOS CPU 亲和（`MacHostOperations.setProcessAffinity()`）**：原来继承 Posix 的 `taskset -pc`，macOS 无 `taskset`，调用必以模糊的「设置失败」告终。现直接返回 `HostActionVO.fail("macOS 不支持把进程绑定到指定 CPU 核（没有 taskset 等按核绑定接口）；可用「优先级」调整调度倾向（renice），亲和设置在 macOS 上不生效")`。优先级仍继承 Posix `renice`（macOS 自带，可用）。
3. 证据：`temp/fw-accept/java/.../MacOpsProbe.java` **21/21**（6 条样本 plist：/Library LaunchDaemons 默认启用、LaunchAgents Disabled 键、~/Library 用户代理默认启用、system 覆盖 true 禁用、gui 覆盖 true 禁用、缺 Label 回落文件名、损坏 plist 跳过；`print-disabled` 解析；域判定；反射确认三个方法声明在 `MacHostOperations` 自身；亲和返回失败且文案含 macOS/不支持；非法标签与空项被拒）。
4. 仍保留的明确不支持/限制（未改）：Windows `mount/unmount/releaseDeletedFile` 默认失败（`deletedFiles` 明确 unsupported）、Windows `applyNetworkConfig` 提示仅支持 NetworkManager 主机、macOS `releaseDeletedFile` 明确失败（无 `/proc`）、macOS `mount/unmount` 仍继承 Posix 的 `mount/umount`（未做 `diskutil` 适配）、`restartProcess` 在 Linux/macOS 只回「指令已下发」不回执新 PID、Linux 防火墙写操作只走 iptables-legacy 且不持久化。除防火墙外其余操作无专门单测（本轮新增 macOS 启动项/亲和单测，其余仍为源码核对）。

## 六、本轮验证索引

- 后端：`DevicesTreeProbe` 33/33（`temp/fw-accept/run-devices-tree.log`）、`ScheduledTasksProbe` 26/26（`temp/fw-accept/run-sched-tasks.log`）。
- 前端：`temp/fw-accept/probe-devices-tree.mjs` 40/40（`result-devices-tree.txt`；截图 `shots/DT1~DT6` 设备树、`shots/ST1~ST4` 任务计划）。
- 定向 `vue-tsc`（`temp/fw-check/tsconfig.json`，含 ArgusDevices / ArgusSchedule / ArgusFirewall / AssetsView / hostRuntime / routes）触碰文件 0 错。
