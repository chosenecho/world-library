# 世界资料库

> **项目公告**
>
> 世界资料库已作为独立项目运行，面向全球采集、审核、检索和交付来源可追溯的资料。经纬志是下游应用之一，资料范围和采集计划不限于经纬志需要。当前公开仓库只包含代码、测试和文档，原始资料、数据库与交付包保留在 Git 之外。

本仓库独立完成资料入库、原件恢复、统计处理、地理计算、国别档案生成、数据验证和离线资料包交付。构建不读取经纬志的工作树、旧站、已发布包或历史 SQLite。当前发布选集为经纬志，资料目录仍可保存未被该应用采用的内容。

## 文档入口

- [文档索引](docs/README.md)
- [产品需求](docs/project/PRD-WORLD-LIBRARY.md)
- [系统架构](docs/project/ARCHITECTURE-WORLD-LIBRARY.md)
- [开发计划](docs/project/DEVELOPMENT-PLAN-WORLD-LIBRARY.md)

## 从原件构建

使用 Python 3.12，在本项目目录运行。已有独立 .deps 时跳过安装。每次使用新的工作和输出路径，预留至少 8 GB 空间。存储目录可移到其他磁盘。

~~~powershell
python -m pip install -r engine/requirements.txt --target .deps
python -B -X utf8 build_library.py --store ../world-library-data --work ../world-library-data/work-new --output ../world-library-data/releases/edition-new
~~~

原件与正式记录是必需输入。raw_build.py 按来源锁、正式输入配置、国家与专题清单读取 inventory.sqlite 和 supplement/inventory.sqlite，逐项核对对象摘要。旧站点和候选目录均不在输入范围。工作目录中的 atlas 从空目录生成。baseline.csv 是审计差异签名表，仅用于生成数据变化报告。

engine/steps.json 定义先后顺序。国家说明、地图数据、人口栅格、专题、补录、遥感、统计导出均在本项目处理。engine/web_files.json 只记录交付协议中的页面资源名。使用方自行提供这些文件。结构和原件验证通过后，release.py 生成 v2 资料包。成功后输出 manifest.json 的 SHA256。

## 查询与验证

~~~powershell
python -X utf8 library.py read KOR NV.IND.MANF.ZS 2021
python -X utf8 library.py objects directory KOR
python -X utf8 library.py file data/curated/indicator-supplements.json
python -X utf8 test_migration.py
~~~

默认选集为 independent-v2。其他版本使用 library.py --release 版本名 read 等命令。catalog.sqlite 中 definition 为指标定义，reading 为多来源读数，objects 为分类记录；同号遥感记录按集合、编号和序号区分。legacy 为沿用原有统计口径的读数，不能推定为直接观测。assets/atlas.sqlite 保留国别和地区表。

## 采集与维护

capture.py 创建源文件清单和内容寻址副本，只写入 --store 指定的资料目录，不创建第二份本地备份。原件更新请建立独立输入版本并核对锁，不覆盖已验证的旧对象。

代码版本由 GitHub 管理。本项目和资料目录不维护本地版本库、activate/current/rollback 命令、快照或备份恢复功能。

原始资料和交付包保存在 Git 之外，禁止整包公开。第三方资料保留各自许可、来源、缺失语义和使用限制。产品边界和系统设计以文档目录中的 PRD 与架构为准。

## 本地采集与复核

在本项目目录运行以下命令。浏览器打开终端打印的完整链接，链接中含本次启动的访问令牌，请仅在本机使用。按 Ctrl+C 停止服务。

~~~powershell
python -B -X utf8 portal.py --store ../world-library-data --port 8766
~~~

1. 在来源管理登记机构、语言和使用条款。网址可留空，检查周期为 0 时手动执行，1 至 3650 天时在服务运行期间按期检查。
2. 进入采集任务，选择来源并上传文件、文件夹或提交公网 HTTPS 最终地址。仅支持 IPv4 的 443 端口，单件上限 128 MiB。失败项可单独重试。网址续传依赖强 ETag 和 Range 支持，浏览器中断时未入队文件需要重新选择。
3. 选择核对原件。系统校验 SHA-256，文本预览最多 8 KiB，其他文件可下载后核对。填写标题、定位、校正内容与审核结论。每次保存都追加一条历史记录，多窗口提交冲突时需重新打开。
4. 草稿、原件、任务与审核历史在存储目录下的 maintenance 中。相同原件按摘要去重，独立保留采集记录和采集时的许可。审核结果不会自动发布或写回正式库存。

测试在临时目录运行。浏览器验收另需 Playwright 和 Chromium，可用 MAP_BROWSER_EXECUTABLE 指定路径。

~~~powershell
python -B -X utf8 -m unittest -v test_portal test_migration
python -B -X utf8 portal_browser.py
~~~

## 馆藏查询与交付

在两个终端分别启动读者端和维护端，均只监听本机地址。

~~~powershell
python -B -X utf8 reader.py --store ../world-library-data --port 8770
python -B -X utf8 portal.py --store ../world-library-data --port 8766
~~~

- 读者端打开 http://127.0.0.1:8770/ 。启动时从 releases/independent-v2/catalog.sqlite 在临时 SQLite 库建立只读检索索引，服务关闭时释放，检索对象、关系、地理记录和统计序列。未提供此选集时仍可查询独立发布的馆藏。可叠加关键词、地区、主题、语言、资料类型、来源、描述年代、出版年份、授权状态和地图范围。概览最多画 5,000 个匹配位置与当前页几何，计数以完整结果为准。
- 点击条目查看依据、趋势、关联对象或版本。可用换页符分隔校正文字的各页。原件中的文本与常见图片支持直接预览，PDF 等文件下载后阅读。批量下载支持选中条目和筛选结果，预览标出可取与受限项，馆藏变动后重新预览。
- 维护端使用控制台带令牌的链接。待审资料可单独登记书目，或核对原件、补录历史名称、关联对象、经纬度、表格及识别文字。校正后的 CSV 首行应注明列名和单位。默认仅目录可见。分发正文或原件须有相应授权，受限或授权改变的来源仅保留目录。来源条款由维护者核实。
- 收录缺口按预期名称、来源及填写的地区、主题和年代匹配已发布记录，可从缺口页直接发起网址补采。未出版资料先登记状态。
- 版本发布页每次选择一条已核对记录或撤回编号，填公开说明，核对预览后在本机发布。新原件合并到已有书目时，在复核中填写关联编号 WL-… 。每次更新保留历史，撤回后查询、历史、原件接口和新包不再返回撤回内容。已离线获取的旧副本无法远程清除。
- 发布的通用馆藏与经纬志专用选集分开。完整包从版本 0 获取，增量包填写已有版本号。核验 manifest.json 的文件摘要后，先移除 changes.json 涉及的编号，再导入 records.json。仅有原件权限的内容进入 objects。包仅供本机授权使用，不自动部署。

~~~powershell
python -B -X utf8 -m unittest test_migration test_portal test_editorial test_reader
python -B -X utf8 portal_browser.py
python -B -X utf8 reader_browser.py --real
~~~

