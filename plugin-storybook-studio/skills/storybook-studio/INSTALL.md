# 本地安装清单（storybook-studio）

技能包本身只是文件：**解压即用，没有构建步骤**。需要装的是下面这些运行依赖。

## 一、必装

| # | 组件 | 最低版本 | 用途 | 装不上会怎样 |
|---|---|---|---|---|
| 1 | Node.js | ≥16（实测 22） | 跑 `sb.mjs` | 整套不能跑 |
| 2 | ffmpeg + ffprobe | 5.x+ | 拼音频、烧字幕、压课件图 | 出不了片和课件 |
| 3 | 中文字体 Noto Sans CJK TC/HK | — | 字幕字形（繁体粤语必须 TC/HK） | 字幕出豆腐块 |
| 4 | Python 3 + edge-tts | Python ≥3.8 | 粤语配音（路线 A） | 改走路线 B：外部 TTS 落盘 + `sb.mjs sync` |
| 5 | 生图后端（外部能力） | — | 每页插画 | 没有它就没有插画；**不能用代码画图顶替**。想省额度就本地跑，见 `references/setup.md` 的「本地生图后端」（需 NVIDIA 显卡 8-24GB 显存） |

## 二、按需

| 组件 | 什么时候要 | 缺了会怎样 |
|---|---|---|
| pinyin-pro | 只做国语版 `--ruby` 拼音注音时 | 国语稿自动降级为无注音；粤语稿完全不需要 |
| 内置 6 首 BGM | 想用现成垫乐时 | `sb.mjs bgm --dir <JOBDIR> --synth` 代码合成兜底，无授权负担 |
| pypinyin | pinyin-pro 装不上时 | 同上，不影响粤语路线 |

## 三、一键安装

先装系统件，最后让脚本装 Python 件：

**macOS**
```bash
brew install node ffmpeg
brew install --cask font-noto-sans-cjk
node scripts/sb.mjs doctor --install      # 装 edge-tts 到 SB_DEPS
```

**Windows（PowerShell，管理员）**
```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
# 字体：下载 Noto Sans CJK TC 后双击安装
node scripts/sb.mjs doctor --install      # 装 edge-tts 到 SB_DEPS
```

**Linux（Debian / Ubuntu）**
```bash
sudo apt install -y nodejs npm ffmpeg fonts-noto-cjk python3-pip
node scripts/sb.mjs doctor --install      # 装 edge-tts 到 SB_DEPS
```

> `doctor --install` 把 edge-tts 装进 `SB_DEPS/python`（默认 `~/.cache/storybook-studio/python`），
> 跟着工作区走、持久、也不污染系统目录——`/usr/local` 里的 Python 包在容器/云环境里会被清掉。

## 四、网络受限时的两个坑

1. **pip 装不上 edge-tts**（直连 PyPI 超时）：`sb.mjs doctor --install` 已内置镜像兜底，依次试
   `SB_DEPS/python`（镜像→直连）→ `--user`（镜像→直连）→ 系统。
   想手动装到持久位置：
   ```bash
   pip install -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com \
     --target ~/.cache/storybook-studio/python edge-tts
   ```

2. **`doctor --install` 装 ffmpeg 失败**：它会从 GitHub 下载静态二进制，国内经常超时。
   先用系统包管理器装 ffmpeg（见上面三行），doctor 探测到系统 PATH 就不再去装。

## 五、自检

```bash
cd storybook-studio
node scripts/sb.mjs doctor      # 期望 5 行全绿
node scripts/sb.mjs spec env    # 技术栈清单速查
```

MCP server（网页 / 助手接单用，另开一个终端）：
```bash
node scripts/sb.mjs serve --mcp --http 5179
curl http://127.0.0.1:5179/health   # 看到 {"ok":true,...} 就是就绪
```

字体单独确认（要看到 TC/HK）：
```bash
fc-list :lang=zh family | grep -iE 'TC|HK' | head
```

粤语音色单独确认（要看到 3 个 zh-HK）：
```bash
edge-tts --list-voices | grep zh-HK
```

## 六、不需要的东西

- **不需要 GPU**：渲染走 CPU ffmpeg，720p 3 页约 11s
- **不需要 Docker / 数据库 / 任何服务器**
- **不需要 ImageMagick / PIL**：技能明令禁止代码修图（画面不对只改提示词重出）
- **不需要联网做渲染**：配音与出图之后的所有环节（check / render / html）全离线

## 七、体量与落点

- 依赖体积约 50MB；第三方包装在 `~/.cache/storybook-studio`（可用环境变量 `SB_DEPS` 改），**不污染技能包**
- 网络只在配音（edge-tts）与出图时需要
- 技能包可直接放任意目录，脚本全部走相对路径
