---
title: 常用技巧
published: 2026-04-25
description: ' '
image: ''
tags: []
category: ''
draft: false 
lang: ''
---

<details>
<summary>目录</summary>

- [媒体处理](#媒体处理)
    - [MP4 转 GIF](#mp4-转-gif)
- [快捷指令（iOS / iPadOS）](#快捷指令ios--ipados)
    - [以结构化文本的形式获取指定文件夹下的所有文件](#以结构化文本的形式获取指定文件夹下的所有文件)
- [VS Code](#vs-code)
    - [使 C++ Helper 生成的函数实现的左大括号不换行](#使-c-helper-生成的函数实现的左大括号不换行)
- [网络](#网络)
    - [在其他设备使用安卓手机的代理](#在其他设备使用安卓手机的代理)
- [其他](#其他)
    - [清空包含大量文件的文件夹](#清空包含大量文件的文件夹)
    - [Galgame 字幕常用字体](#galgame-字幕常用字体)

</details>

## 媒体处理

### MP4 转 GIF

将 `input.mp4` 转换成 15 帧、720P 的 `output.gif`

```bash
ffmpeg -i input.mp4 -vf "fps=15,scale=720:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" output.gif
```

## 快捷指令（iOS / iPadOS）

### 以结构化文本的形式获取指定文件夹下的所有文件

1. 获取[文件夹]的内容
2. 从[文件夹内容]获取[名称]
    - 搜索 `详细信息` 获得
3. 使用[新行]合并[名称]

![图片](ipad-file-list-shortcut.webp)

## VS Code

### 使 C++ Helper 生成的函数实现的左大括号不换行

> [!NOTE]
>
> 仅保证适用于 `0.3.4` 版本，但从实现方法来看，其他版本大概率也可用。

用 VS Code 打开 `~/.vscode/extensions/amiralizadeh9480.cpp-helper-0.3.4`，全局搜索 `\n{`（应有 2 处匹配），将所有结果替换为 ` {`，然后重启 VS Code 即可。

## 网络

### 在其他设备使用安卓手机的代理

若代理工具有类似局域网连接或局域网共享的选项，将其开启，然后其他设备的代理使用安卓手机 IP + 安卓手机代理端口即可。

若代理工具不支持局域网共享，可以使用以下方式，以[穿梭](https://www.transocks.com/)（Transocks，包名为 `com.fobwifi.transocks`）为例，命令均以 root 权限执行。

1. 获取代理软件进程的 PID。  
    ```bash
    ps -ef | grep com.fobwifi.transocks
    # 示例输出
    # u0_a425  14110  1721  8 19:33 ?        00:00:46 com.fobwifi.transocks
    # u0_a425  14268  1721  0 19:33 ?        00:00:00 com.fobwifi.transocks:background
    # root     31650 30956  1 19:42 pts/3    00:00:00 grep com.fobwifi.transocks
    ```
    则两个进程的 PID 分别为 `14110` 和 `14268`。
2. 获取代理软件使用的端口。  
    ```bash
    ss -tulpn | grep 14110
    ss -tulpn | grep 14268
    # 示例输出（仅第二条有输出）
    # udp   UNCONN 0      0                                   127.0.0.1:7891       0.0.0.0:*    users:(("ocks:background",pid=14268,fd=115))
    # udp   UNCONN 0      0                                           *:47949            *:*    users:(("ocks:background",pid=14268,fd=142))
    # tcp   LISTEN 0      128                                   0.0.0.0:41295      0.0.0.0:*    users:(("ocks:background",pid=14268,fd=118))
    # tcp   LISTEN 0      128                            127.184.56.190:39097      0.0.0.0:*    users:(("ocks:background",pid=14268,fd=112))
    # tcp   LISTEN 0      128                                 127.0.0.1:7890       0.0.0.0:*    users:(("ocks:background",pid=14268,fd=113))
    # tcp   LISTEN 0      128                                 127.0.0.1:7891       0.0.0.0:*    users:(("ocks:background",pid=14268,fd=114))
    ```
    其中处于 `LISTEN` 状态的端口都有可能可行，`0.0.0.0` 的端口应当优先尝试。
3. 经尝试，使用这四个端口均无法让电脑连接手机的穿梭代理，此时可以配置 iptables 端口转发。  
    ```bash
    sysctl -w net.ipv4.conf.all.route_localnet=1
    iptables -t nat -A PREROUTING -p tcp --dport 7890 -j DNAT --to-destination 127.0.0.1:7890
    ```
    这会将外部传入手机 `7890` 端口的流量转发给本地 `7890` 端口，之后电脑代理设置 `手机 IP:7890` 即可使用手机代理。

## 其他

### 清空包含大量文件的文件夹

> [!NOTE]
>
> 仅限 Windows。

使用 `robocopy` 将空文件夹镜像到目标文件夹，实现目标文件夹的清空。

#### CMD

```batch
mkdir empty
robocopy empty <target> /MIR /MT:64 /NP /NJS /NJH /NC /NFL /NDL > nul
rmdir empty
```

#### PowerShell

```powershell
mkdir empty | Out-Null
robocopy empty <target> /MIR /MT:64 /NP /NJS /NJH /NC /NFL /NDL | Out-Null
rmdir empty
```

速度参考：SSD（WD PC SN560 SDDPNQE-1T00-1102）清空 42322 个文件、709 MB 的 node_modules 用时 28.6 秒。

> [!CAUTION]
>
> 清空后不可恢复，请谨慎使用。

### Galgame 字幕常用字体

- 华文中宋（STZhongsong）
