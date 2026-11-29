# 高考倒计时

- 按北京时间显示距离高考的剩余天数、小时、分钟和秒数
- 适配手机、电脑和教室投屏，支持浏览器全屏
- 每日一言可手动刷新，语录暂时无法获取时会显示已有寄语

高考结束后自动切换到下一年。

示例站点：[https://blog.xingchencloud.top/gkdjs.html](https://blog.xingchencloud.top/gkdjs.html)

# 修改使用

克隆本仓库

```bash
git clone https://github.com/Gasolcloudteam/Countdown
```

在浏览器中打开 `index.html` 即可运行。复制或部署时，请同时保留 `gk.css`、`gk.js` 和 `assets/mountain-dawn.webp`，并保持它们的相对路径。

#### 一些修改说明

主面板按北京时间每天从必应中国区最近 8 张壁纸中随机选一张，同一浏览器在当天保留选图。图片加载失败时使用本地的 `assets/mountain-dawn.webp`。

如果遇到突发情况（比如前几年新冠）导致高考时间调整，可自行更改相关代码。本代码可以直接编辑保存后在浏览器打开查看，也可以自己部署到服务器绑定域名随时查看，如果您是老师，可以将其作为班级教学电脑桌面壁纸。

## 更新日志

### 2026-07-25 视觉优化与倒计时重构

**视觉风格优化**
- 字体升级：使用系统字体栈（`system-ui` + CJK 字体），替代原来的 Arial，提升中文显示清晰度
- 遮罩层重做：将纯白色遮罩改为深色渐变遮罩（上 15% → 下 55%），背景图片更通透
- 移除彩虹色循环动画，改为纯白色文字 + text-shadow 保证可读性
- 所有文字添加 `text-shadow`，在动态背景上保持清晰
- 开启字体平滑（`-webkit-font-smoothing: antialiased`）
- 添加 `prefers-reduced-motion` 无障碍支持

**倒计时数字凸显**
- 将倒计时从一行文字（`48时 45分 32秒`）重构为四张独立卡片
- 每张卡片：深色半透明背景 + 毛玻璃模糊（`backdrop-filter: blur(8px)`）+ 细边框 + 圆角
- 数字使用 monospace 字体，最大 64px 加粗显示
- 单位标签（天/时/分/秒）小号半透明，不抢视觉焦点
- 窄屏自动换行（`flex-wrap: wrap`）

**页脚改进**
- 添加底部渐变背景，与遮罩层自然过渡
- 链接添加 hover 下划线和 focus-visible 焦点环（无障碍）
- 文字颜色适配深色背景

**自动切换逻辑确认**
- 高考期间（6月7日-9日）自动显示祝福语
- 高考结束后（6月9日18:00）自动切换到下一年倒计时
- 逻辑无需修改，已验证正确

**代码清理**
- 移除动态取色功能（`useDynamicColor`、`setAutoColor()`、`getAverageRGB()`）及相关配置
- 移除服务器时间功能（`useLocalTime`、`fetchServerTime()`），统一使用本地时间
- 移除未使用的 CSS 变量（`--ink`、`--paper`、`--accent` 等）
- 移除 `.auto-color` 上已无用的 `transition` 动画
- 清理 HTML 中过时的注释

## 贡献

欢迎贡献！请提交拉取请求。

## 致谢以下项目

随机一言功能基于 <a target="_blank" href="https://hitokoto.cn/">一言</a> API 实现。每日壁纸参考[《必应每日壁纸 API》](https://www.cnblogs.com/xkboi/p/16062027.html)，静态页面通过 [CORS.dev](https://cors.dev/guides/bing-image-of-the-day-api) 读取壁纸列表，图片由必应提供。

## 许可证

> MIT License
>
> Copyright (c) 2024 星尘
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
