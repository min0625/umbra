# Umbra

從天體力學算出 1900 到 2100 年的每一次日食，並在地球儀上看月影掃過。沒有任何相依套件，也沒有內建日食表。

**線上版：<https://min0625.com/umbra/>**

![2070 年 4 月 11 日的日全食，影帶擦過恆春](docs/screenshot.jpg)

圖中是 2070 年 4 月 11 日，下一次掃過台灣的日全食。恆春會進入本影 1 分 49 秒，台北只看得到偏食。

## 開始使用

需要 Node.js 20 以上，不必安裝任何套件。

```sh
npm start                 # 在 http://localhost:8080 開啟地球儀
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

### 程式庫

```js
import { eclipseOn, eclipses, localEclipse, observer } from './src/index.js'

const eclipse = eclipseOn('2027-08-02')
eclipse.type                  // 'total'
eclipse.pathAt(eclipse.jd)    // { center, left, right, width, duration, ... }
localEclipse(eclipse, observer(25.69, 32.64)).duration   // 全食秒數

for (const e of eclipses(2026, 2030)) console.log(e.date, e.type)
```

## 準確度

| 對照來源 | 範圍 | 結果 |
| --- | --- | --- |
| NASA 五千年日食目錄 | 1901–2100 年全部 452 次 | 種類與沙羅序列全部相同；食甚時刻差 1.7 秒以內；中心線上全食與環食長度差 0.7 秒以內 |
| JPL DE440 星曆 | 1900–2100 年每個新月 | 影軸位置均方根誤差 0.5 公里，最大 2.1 公里 |
| 美國海軍天文台 | 4 組地點與日期 | 各接觸時刻差 3 秒以內 |

前後兩項寫成了測試。DE440 的比對需要 114 MB 的星曆檔，所以不在測試裡，可以執行 `tools/compare-de440.py` 重現。

已知限制：

- **未來的時刻受地球自轉限制。** ΔT（力學時與世界時的差）無法準確預測，到 2100 年可能差一分鐘以上。上表和 NASA 的比對用的是力學時，不含這項誤差。
- **月球當成正圓。** 沒有計入月緣山谷，全食邊界附近的接觸時刻會差幾秒。本影採用 NASA 的月球半徑 k = 0.272281。海軍天文台用的值似乎較大，所以它的全食長度多出幾秒。
- **掠過地球邊緣的日食，路徑寬度僅供參考。** 影子很斜時，「寬度」怎麼定義會影響結果。|γ| 大於 0.95 時，和 NASA 最多差約一成；1986 年 10 月 3 日那次（寬 1 公里）則算不出寬度。
- 不考慮地形遮蔽；仰角不含大氣折射，只有日出日落的判斷有計入。

## 運作方式

1. `src/ephemeris.js` 用截斷後的 ELP/MPP02（月球）與 VSOP87B（地球）級數求日月視位置，再加上歲差與章動。
2. `src/eclipse.js` 找出靠近交點的新月，把日月位置轉到隨地球自轉的座標，並用切比雪夫多項式內插。之後的計算都只查多項式，算完 454 次日食約需半秒。
3. `src/geometry.js` 求半影與本影錐和 WGS84 橢球的交點，得出種類、中心線和南北界。
4. `src/local.js` 算出單一地點的各接觸時刻、食分與日月的相對方位。
5. `web/globe.js` 在 GPU 上逐像素計算太陽被遮住的比例，所以畫面上的影子就是計算結果，不是貼圖。

`src/data/` 和 `web/land.js` 由 `tools/` 裡的腳本產生，用法寫在各檔案開頭。

## 觀測安全

只有日全食完全遮住太陽的那幾分鐘可以用肉眼看。偏食和環食全程都要用合格的日食眼鏡或投影觀察。

## 授權

程式碼採 [Apache License 2.0](LICENSE)。資料來源與授權見 [NOTICE](NOTICE)。日食目錄：Eclipse Predictions by Fred Espenak (NASA's GSFC)。
