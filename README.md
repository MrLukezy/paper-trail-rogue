# 纸径 · 墨潮无尽（Papertrail Rogue）

同一套立体书纸艺风格（Three.js、贴图与音效全程序化生成），玩法换成**无限地图 + 肉鸽循环**：
纸页在脚下不断翻开，你只能往前杀，清空一层就挑一张遗物，第 5、10、15……层是墨王的领地。

![标题](docs/title.png)
![游戏中](docs/play.png)
![三选一](docs/cards.png)

## 跑起来

```bash
node serve.mjs            # 默认 8806，监听 0.0.0.0，局域网可直接访问
node serve.mjs 9000       # 换端口
```

## 肉鸽循环

1. **无限纸页**：以玩家为中心流式生成 7×7 格纸片，走远了自动回收，没有边界也没有地图上限。
2. **清层**：每层要打掉 `6 + 层数×2` 只墨怪；层数越高，怪越多、血越厚，还会混入飞蛾与重甲。
3. **三选一**：清空一层后从 3 张遗物里挑 1 张，效果立刻生效（伤害、范围、攻速、移速、生命、吸血、墨爆、掉落、回春、翻滚）。
4. **Boss 层**：第 5 / 10 / 15… 层清完之后墨王从纸面站起来；它倒下同样给一次三选一。
5. **死亡即结束**：一次 run 只有一条命，倒下显示层数/遗物/用时，`R` 立刻重开；最深纪录存在 localStorage。

## 操作

| 按键 | 作用 |
| --- | --- |
| `W A S D` / 方向键 | 走 |
| `Shift` / `C` | 跑 / 慢走 |
| 鼠标左键 / `J` | 挥杖（三连击，第三下回旋斩） |
| `空格` | 翻滚（无敌帧） |
| 鼠标右键 / `Q` | 纸飞机 |
| `1` `2` `3` | 选遗物 |
| `N` / `V` / `M` | 昼夜 / 视角 / 音乐 |
| `R` | 死亡后重开 |

## 结构

```
index.html        页面骨架与纸质 UI 样式（纸标签、图钉、卡片）
js/main.js        主循环、层数导演、遗物结算、光照
js/world.js       无限纸页：流式纸片、立牌弹起、碰撞、群系
js/relics.js      10 张遗物定义与三选一池
js/hud.js         心数、层数与进度、遗物栏、Boss 血条、卡片
js/player.js      纸偶旅人（含遗物加成钩子）
js/monsters.js    墨怪 AI（复用上一版）
js/art.js         程序化剪影贴图
js/paper.js       纸材质 shader 与后处理
js/assets.js      生成式遗物图标清单
assets/           模型生成的美术资源（见下）
tools/            serve + 校验 + 截图 + 切图脚本
vendor/           three.js（本地化，MIT）
```

## 生成的美术资源

遗物图标与标题背景是调 HFSY 平台用 `gpt-image-2.5` 生成的 1K 图：

- `assets/keyart.png` — 标题背景（1254×1254）
- `assets/relic-*.png` — 一张 3×3 图标拼图切成 9 张 256×256（`tools/slice-assets.mjs`）

第 10 张遗物「回春」没有图标，HUD 会自动退回手绘字符 `❀`。

## 自检

```bash
node tools/check.mjs     # 模块 / import / DOM id 静态校验
node tools/qa.mjs all    # 无头 Chrome 真按键：无限地图滚动、清层、三选一、Boss 层、死亡、重开
node tools/shot.mjs      # 截图 + 生成资源解码校验
```

`qa.mjs` / `shot.mjs` 需要 `puppeteer-core` 和本机 Chrome。

## 说明

- 世界与上一版「纸径」共用同一套纸艺美术与音效代码，但地图从一张固定纸页改成了流式无限地图。
- 遗物数值都在 `js/relics.js` 的 `RELICS` 里，改成新条目即可自动进入三选一池。
- 页面底部标注了生成模型与模型用时（`js/build.js`，由 `tools/stamp.mjs` 写入）。