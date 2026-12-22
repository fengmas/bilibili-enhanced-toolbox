# 哔哩哔哩增强工具箱

![哔哩哔哩增强工具箱设置面板](https://i.ibb.co/RGKVsMwx/settings-panel.png)

一个轻量的 B 站桌面端用户脚本，用于清理推荐广告、后台预加载视频，并减少“最常访问”切换中的重复点击。

当前版本：`1.1`

## 功能预览

![功能标注](https://i.ibb.co/1JZpSsWG/settings-annotated.png)

| 序号 | 功能 | 默认状态 |
| --- | --- | --- |
| 1 | 清理推荐信息流中的广告卡片 | 开启 |
| 2 | 自动选择“最常访问”，每条路由只执行一次 | 开启 |
| 3 | 滚动接近列表底部时，在后台预加载指定行数 | 开启 |
| 4 | 调整预加载行数、触发距离和加载间隔 | `20` 行 / `2` 屏 / `1.5` 秒 |

## 功能

- 清理首页推荐中的广告卡片，跨行自动补位，不保留空白网格。
- 用户滚动到距离列表底部指定距离时，通过 B 站原生加载器在后台追加视频。
- 预加载不会移动当前视口，也不会伪造视频卡片。
- 自动选择“最常访问”仅执行一次，用户之后切换到“最新关注”不会被覆盖。
- 提供可持久化的设置面板，可随时开关功能或调整预加载参数。

## 安装

本项目使用 [脚本猫 ScriptCat](https://scriptcat.org/) 管理用户脚本。

![脚本猫官网](https://i.ibb.co/TB6rbVBp/scriptcat-home.png)

### 从 GitHub 一键安装

1. 安装脚本猫浏览器扩展，并确认扩展已启用。
2. 点击 [安装脚本](https://github.com/fengmas/bilibili-enhanced-toolbox/raw/refs/heads/ai/release-1.1/bilibili-enhanced-toolbox.user.js)。
3. 脚本猫会打开脚本安装页，确认脚本名称和版本为 `1.1` 后点击“安装”。
4. 打开或刷新 [哔哩哔哩首页](https://www.bilibili.com/)。
5. 页面右下角出现设置按钮，表示脚本已生效。

如果第 2 步只显示了脚本源码，请复制浏览器地址栏中的 GitHub Raw 链接，在脚本猫的“脚本列表”中选择“添加脚本”，粘贴链接后导入。

### 手动导入

1. 下载仓库中的 [`bilibili-enhanced-toolbox.user.js`](https://github.com/fengmas/bilibili-enhanced-toolbox/blob/ai/release-1.1/bilibili-enhanced-toolbox.user.js)。
2. 打开脚本猫，进入“脚本列表”，点击“添加脚本”。
3. 将脚本内容粘贴到编辑器并保存，或用脚本猫的“导入”功能选择下载的 `.user.js` 文件。
4. 打开或刷新 [哔哩哔哩首页](https://www.bilibili.com/)。

脚本需要 `GM_addStyle`、`GM_getValue` 和 `GM_setValue` 权限，用于注入样式和保存设置。脚本猫支持这些权限，安装时请允许对应访问。

## 设置

点击页面右下角的设置按钮打开面板。

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 清理推荐广告卡片 | 开启 | 隐藏广告所属的最外层网格单元，后续卡片自动补位 |
| 自动选择“最常访问” | 开启 | 每个关注列表路由只自动选择一次 |
| 自动预加载视频 | 开启 | 接近列表底部时触发后台预加载 |
| 每次预加载行数 | `20` | 可设置 `1-100` 行 |
| 触发距离 | `2` 屏 | 距离列表底部多少屏时触发 |
| 加载间隔 | `1.5` 秒 | 两次后台加载之间的等待时间 |

设置保存在脚本猫的脚本存储中，不会上传到网络。

## 工作方式

![工作流程](https://i.ibb.co/DJ5wMBJ/workflow.png)

### 广告清理

脚本识别同时带有“广告”或“推广”角标的视频卡片，将广告所在的最外层信息流网格单元移出布局。B 站原有的 CSS Grid 会重新排列后续卡片，完成顺位补位。

### 后台预加载

脚本定位 B 站首页的 `.load-more-anchor`，在保持页面布局和用户滚动位置不变的情况下触发 B 站自己的加载逻辑。当页面距离底部不足设定屏数时，按“目标行数 × 当前列数”计算目标卡片数量，加载到设定行数或连续两次没有新增卡片为止。

预加载是后台追加，不会伪造卡片，也不会把视口跳到列表底部。

### 最常访问

脚本只在进入关注列表时选择一次“最常访问”。同一路由下用户改选“最新关注”后，脚本不会再次覆盖用户的选择。

## 兼容性

- 适用于桌面版 Chrome、Edge 和脚本猫 ScriptCat。
- 主要适配 `https://www.bilibili.com/` 首页及关注列表页面。
- B 站页面结构更新后，相关 DOM 选择器可能需要调整。

## 开发检查

```powershell
node --check .\bilibili-enhanced-toolbox.user.js
```

## 项目结构

```text
bilibili-enhanced-toolbox/
├── bilibili-enhanced-toolbox.user.js
├── README.md
├── LICENSE
├── .gitignore
└── docs/
    └── images/
```

## 隐私

脚本不收集、不上传账号信息或浏览数据。它只在本地读取和修改 B 站页面，并保存用户主动配置的设置。

README 中的截图和流程图托管在 ImgBB；本地原图同时保存在 [`docs/images`](docs/images)。

## 许可证

[MIT](LICENSE)
