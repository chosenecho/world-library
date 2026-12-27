# 读者端离线地图

[返回使用指南](FRONTEND.md) · [打开本机地图](http://127.0.0.1:8770/?view=map)

## 使用与判读

- 首次打开显示地理底图。拖动平移，用滚轮、双击、双指或右下角的加减按钮缩放。点击国家或输入地名，打开该地资料。用键盘聚焦地图后，方向键平移，+ 和 − 缩放，Home 回到全球，回车选择中心位置。系统开启“减少动态效果”时，地图直接定位。
- 全球使用 Natural Earth I 投影。放大时连续过渡到局部墨卡托投影，纬度超过 80° 的区域使用切线延伸，保留两极。比例尺按当前中心的东西向距离估算。视图、点选和框选使用相同的投影与逆投影。不同纬度的显示比例会变化。
- “图层”中可选择空间记录、遥感目录或统计着色。每条有有效坐标的匹配记录计一次，同址记录保留。聚合标记的数字为记录数，随缩放和视野重新计算。地图下的列表展示完整筛选范围，分页显示。点位落在视野外时，顶部视野计数会小于列表计数。仅当前页显示记录的详细几何。
- 统计颜色使用当前指标、当前来源、全部年份中有效数值的分位数组，播放时组界保持不变。灰色表示无值或没有收录该地区。没有关联轮廓的地区仍可查表。投影和底图仅供资料查询，不能用作测量、导航或边界认定。遥感目录不提供卫星影像像素。
- 底图中的地形、河湖和地名供定位。馆藏资料、链接、统计值和可选地区来自当前选集与获准公开的记录。未安装选集时，仍可查询已发布且带坐标的本地馆藏。地图不会把底图要素导入资料库。

## 运行与数据流

Python 服务仅对本机开放。无需联网地图、第三方令牌、Node.js 或 GIS 运行环境。界面用浏览器原生模块、Canvas 和 Web Worker。`webui.py` 只允许特定静态资源，制图用的输入包与脚本不会通过读者服务开放。

- `/meta` 列出地区、可用的地区别名、指标和选集中的地理单元映射。`/suggest?q=…` 仅返回可公开的标题匹配建议。
- `/boundaries?format=polygons` 保留选集面几何的内环。`/transport?box=…` 按经纬度窗口读取已安装选集里的道路与铁路，按需构建临时索引。没有道路或铁路记录的范围仅绘制基础图层。
- `/search` 返回计数、目录筛选项和分页记录。点位独立使用 `/positions`，沿用检索条件，忽略页码与排序。数据为小端二进制，按经度、纬度各一个 64 位浮点数排列，每条 16 字节。地图移动时，`reader/atlas-worker.js` 在浏览器里重新聚合已有位置，不重复下载全量坐标。
- `/statistics` 读出选中指标的观测。年份变化、播放和多地区比较在页面内完成。打开资料后返回，会从地址中的 `cam` 恢复经度、纬度和缩放级别。

## 重建随程序提供的底图

`reader/atlas/` 保存已经处理好的显示素材。仅在需要更新素材时执行以下操作。在项目和资料目录之外准备一个临时输入目录。下表版本取自本次使用的 ZIP 内附版本文件。Natural Earth 将这些数据置于公共领域，详见[数据使用条款](https://www.naturalearthdata.com/about/terms-of-use/)。下载地址可能随上游更新而改变，重建前请核对版本。

| 输入包 | 版本 | 用途 |
| --- | --- | --- |
| [HYP_LR_SR_W.zip](https://naturalearth.s3.amazonaws.com/10m_raster/HYP_LR_SR_W.zip) | 2.0.0 | 海陆分层设色和地形阴影 |
| [ne_10m_land.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip) | 5.1.1 | 陆地掩膜 |
| [ne_10m_lakes.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_lakes.zip) | 5.0.0 | 湖泊掩膜与轮廓 |
| [ne_10m_rivers_lake_centerlines.zip](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_rivers_lake_centerlines.zip) | 5.0.0 | 分级河流 |
| [ne_10m_admin_0_map_units.zip](https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_0_map_units.zip) | 5.1.1 | 区域轮廓与海岸 |
| [ne_10m_admin_1_states_provinces_lines.zip](https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_1_states_provinces_lines.zip) | 5.1.0 | 内部分区参考线 |
| [ne_10m_populated_places.zip](https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_populated_places.zip) | 5.1.2 | 中英文地名、坐标与标注顺序 |

Natural Earth 的 10m 表示 1∶1000 万制图比例尺。将第一个包内的 `HYP_LR_SR_W.tif`、`.tfw` 和 `.prj` 解压到输入目录根部，另外六个 ZIP 直接放在该目录。在独立 Python 3.12 环境中从项目根目录执行。

~~~powershell
python -m pip install numpy==2.3.5 Pillow==12.3.0 rasterio==1.5.2 pyshp==2.3.1 shapely==2.2.0
python -B -X utf8 tools/build_atlas.py C:\Temp\natural-earth
~~~

生成 2048 × 1024 与 8192 × 4096 两张 WebP，以及四个压缩 JSON。支持离屏绘图的浏览器在后台按行读取高清纹理，用 16 位索引保存每个像素解码后的原色。颜色种类超出索引范围时退回 32 位像素。离开地图 30 秒后允许回收高清纹理。矢量线坐标以万分之一度为单位存为增量。重建后重启服务，按[浏览器验收说明](FRONTEND.md#开发与验收)复核全球与区域视野、地区面板、框选、缩放、统计与触屏。请勿将上游输入包、临时索引、选集或维护数据放入项目。
