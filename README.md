# Umbra

從天體力學算出 1900 到 2100 年的每一次日食與月食：在地球儀上看月影掃過，也看月球走進地影變成銅紅色。沒有任何相依套件，也沒有內建日月食表。

**線上版：[日食](https://min0625.com/umbra/)、[月食](https://min0625.com/umbra/moon.html)**

![2070 年 4 月 11 日的日全食，影帶擦過恆春](docs/screenshot.jpg)

圖中是 2070 年 4 月 11 日，下一次掃過台灣的日全食。恆春會進入本影 1 分 49 秒，台北只看得到偏食。

![2029 年 1 月 1 日凌晨台北看到的月全食](docs/moon.jpg)

下一次台灣看得到的月全食近得多：2029 年 1 月 1 日凌晨 0 點 52 分食甚，全食長 1 小時 11 分。

## 開始使用

需要 Node.js 20 以上，不必安裝任何套件。

```sh
npm start                 # 在 http://localhost:8080 開啟網頁，月食在 /moon.html
npm test                  # 執行測試
node bin/umbra.js --help  # 命令列工具
```

### 命令列

```console
$ node bin/umbra.js at 22.00 120.74 --type total --from 2026 --tz Asia/Taipei
best view (Asia/Taipei)  seen as  covered  altitude  duration  elsewhere
2070-04-11 09:54:40      total    100.0%   57°       1m49s     total
```

| 指令 | 用途 |
| --- | --- |
| `umbra list 2026 2030` | 列出一段年份內的所有日食 |
| `umbra show 2027-08-02` | 單次日食與中心線 |
| `umbra show 2027-08-02 25.69 32.64` | 從某地看這次日食的各個時刻 |
| `umbra at 25.05 121.53` | 某地看得到的日食 |

每個指令加上 `--moon` 就改算月食，例如 `umbra at 25.05 121.53 --moon --type total`。

### 程式庫

```js
import { eclipseOn, eclipses, localEclipse, observer } from './src/index.js'

const eclipse = eclipseOn('2027-08-02')
eclipse.type                  // 'total'
eclipse.pathAt(eclipse.jd)    // { center, left, right, width, duration, ... }
eclipse.sweep()               // 影帶從日出端到日落端的橫切線，畫地圖用
localEclipse(eclipse, observer(25.69, 32.64)).duration   // 全食秒數

for (const e of eclipses(2026, 2030)) console.log(e.date, e.type)
```

月食有對應的一組：

```js
import { localLunarEclipse, lunarEclipseOn, moonAt, observer } from './src/index.js'

const eclipse = lunarEclipseOn('2028-12-31')
eclipse.contacts              // { p1, p4, u1, u4, u2, u3 }，各接觸時刻的儒略日
const taipei = observer(25.05, 121.53)
localLunarEclipse(eclipse, taipei).type   // 'total'，月亮在地平線上時看得到的最深階段
moonAt(eclipse, taipei, eclipse.jd)       // 仰角、方位、影子在月面上的位置、月面朝向
```

## 準確度

日食：

| 對照來源 | 範圍 | 結果 |
| --- | --- | --- |
| NASA 五千年日食目錄 | 1901–2100 年全部 452 次 | 種類與沙羅序列全部相同；食甚時刻差 1.7 秒以內；中心線上全食與環食長度差 0.7 秒以內 |
| JPL DE440 星曆 | 1900–2100 年每個新月 | 影軸位置均方根誤差 0.5 公里，最大 2.1 公里 |
| NASA 日食路徑表 | 2023–2028 年 5 次 | 影帶兩端的位置差 30 公里以內，因為 NASA 以太陽中心碰到地平線為準，這裡以最後看得到的太陽邊緣為準 |
| 美國海軍天文台 | 4 組地點與日期 | 各接觸時刻差 3 秒以內 |

月食：

| 對照來源 | 範圍 | 結果 |
| --- | --- | --- |
| NASA 五千年月食目錄 | 1901–2100 年全部 457 次 | 種類與沙羅序列全部相同；食甚時刻差 4 秒以內；食分差 0.0005 以內；全食長度差 15 秒以內 |
| JPL DE440 星曆 | 1900–2100 年每個滿月 | 月球相對影軸的位置均方根誤差 0.5 公里，最大 1.9 公里 |

NASA 和海軍天文台的比對寫成了測試。DE440 的比對需要 114 MB 的星曆檔，所以不在測試裡，可以執行 `tools/compare-de440.py` 重現。

已知限制：

- **未來的時刻受地球自轉限制。** ΔT（力學時與世界時的差）無法準確預測，到 2100 年可能差一分鐘以上。上表和 NASA 的比對用的是力學時，不含這項誤差。
- **月球當成正圓。** 沒有計入月緣山谷，全食邊界附近的接觸時刻會差幾秒。本影採用 NASA 的月球半徑 k = 0.272281。海軍天文台用的值似乎較大，所以它的全食長度多出幾秒。
- **掠過地球邊緣的日食，路徑寬度僅供參考。** 影子很斜時，「寬度」怎麼定義會影響結果。|γ| 大於 0.95 時，和 NASA 最多差約一成；1986 年 10 月 3 日那次（寬 1 公里）則算不出寬度。
- **紅月的明暗只是典型值。** 顏色與亮度假設平均雲量、沒有火山灰，實際可能差好幾倍；多次散射也沒有計入。影子大小和接觸時刻不受影響，用的是 NASA 採用的 Danjon 法則（影子比地球大 1%）。
- 不考慮地形遮蔽；仰角不含大氣折射，只有日出日落的判斷有計入。

## 運作方式

1. `src/ephemeris.js` 用截斷後的 ELP/MPP02（月球）與 VSOP87B（地球）級數求日月視位置，再加上歲差與章動。
2. `src/eclipse.js` 找出靠近交點的新月，把日月位置轉到隨地球自轉的座標，並用切比雪夫多項式內插。之後的計算都只查多項式，算完 454 次日食約需半秒。
3. `src/geometry.js` 求半影與本影錐和 WGS84 橢球的交點，得出種類、中心線和南北界。
4. `src/local.js` 算出單一地點的各接觸時刻、食分與日月的相對方位。
5. `src/lunar.js` 把同一套影錐幾何用在地球的影子上，算出月食的各接觸時刻、月亮的方位，以及月面朝向（含天平動）。
6. `src/moonlight.js` 算出地影裡有多少光、是什麼顏色：陽光穿過標準大氣時的折射、瑞利散射與臭氧吸收，對所有高度和整個太陽圓面積分，再經 CIE 配色函數轉成顏色。程式沒有設定影子該放大多少，算出的本影邊緣卻和 Danjon 由觀測歸納的 1% 只差幾公里。
7. `web/globe.js` 在 GPU 上逐像素計算太陽被遮住的比例，所以畫面上的影子就是計算結果，不是貼圖。

`src/data/`、`web/land.js` 和 `web/moon.jpg` 由 `tools/` 裡的腳本產生，用法寫在各檔案開頭。

## 觀測安全

只有日全食完全遮住太陽的那幾分鐘可以用肉眼看。偏食和環食全程都要用合格的日食眼鏡或投影觀察。

月食全程都可以直接用肉眼或望遠鏡看。

## 授權

程式碼採 [Apache License 2.0](LICENSE)。資料來源與授權見 [NOTICE](NOTICE)。日食目錄：Eclipse Predictions by Fred Espenak (NASA's GSFC)。月食目錄：Eclipse Predictions by Fred Espenak and Jean Meeus (NASA's GSFC)。
