"use strict";
const $ = (s) => document.querySelector(s),
  form = $("#filters"),
  article = $("article"),
  selected = new Set();
const labels = {
  region: "地区",
  topic: "主题 / 指标",
  kind: "类型",
  language: "语言",
  source: "来源",
  status: "可用状态",
  q: "关键词",
  from: "起年",
  to: "止年",
  box: "选区",
};
let data,
  page = 0,
  seq = 0,
  world = [],
  current = {},
  detailSeq = 0,
  previewSeq = 0;
function node(tag, text, parent) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  parent?.append(e);
  return e;
}
function button(text, fn, parent) {
  const e = node("button", text, parent);
  e.type = "button";
  e.onclick = fn;
  return e;
}
function highlight(e, text, word) {
  if (!word) {
    e.textContent = text;
    return;
  }
  const pattern = new RegExp(word.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"), "gi");
  let start = 0;
  for (const m of text.matchAll(pattern)) {
    e.append(text.slice(start, m.index));
    node("mark", m[0], e);
    start = m.index + m[0].length;
  }
  e.append(text.slice(start));
}
async function get(path, q = {}) {
  let r = await fetch("/" + path + "?" + new URLSearchParams(q));
  if (!r.ok) throw Error("内容已变更或条件无效，请重新查询。");
  return r.json();
}
const field = (k) => form.elements.namedItem(k);
for (const k of Object.keys(labels).slice(0, 6)) {
  const e = node("select", null, $("#facets"));
  e.name = k;
  e.setAttribute("aria-label", labels[k]);
  e.add(new Option(labels[k], ""));
}
function totals() {
  $("#selected").textContent = "已选 " + selected.size + " 条";
  $("#unpick").disabled = !selected.size;
}
function chips() {
  $("#chips").replaceChildren();
  for (const [k, v] of Object.entries(current))
    if (v && labels[k])
      button(
        labels[k] + " · " + v + " ×",
        () => {
          field(k).value = "";
          search();
        },
        $("#chips"),
      );
}
async function search(n = 0) {
  const id = ++seq;
  current = Object.fromEntries(new FormData(form));
  chips();
  $("#total").textContent = "正在检索…";
  try {
    const d = await get("search", { ...current, page: n });
    if (id !== seq) return;
    data = d;
    page = n;
    for (const [k, items] of Object.entries(d.facets)) {
      const e = k === "year" ? $("#era") : field(k);
      e.replaceChildren(new Option(labels[k] || "年代目录", ""));
      if (k === "year") items.sort((a, b) => b[0] - a[0]);
      for (const [v, c] of items)
        e.add(new Option(v + " (" + c.toLocaleString() + ")", v));
      if (current[k]) {
        if (!items.some(([v]) => String(v) === current[k]))
          e.add(new Option(current[k] + " (0)", current[k]));
        e.value = current[k];
      }
    }
    $("#total").textContent = d.count.toLocaleString() + " 条资料";
    const list = $("#results");
    list.replaceChildren();
    if (!d.count)
      node("p", "没有匹配的资料。可逐项取消上方条件或清除选区。", list);
    for (const r of d.rows) {
      const row = node("div", null, list),
        check = node("input", null, row),
        body = node("div", null, row);
      check.type = "checkbox";
      check.checked = selected.has(r.id);
      check.setAttribute("aria-label", "选择 " + r.title);
      check.onchange = () => {
        check.checked ? selected.add(r.id) : selected.delete(r.id);
        totals();
      };
      button(r.title, () => openDoc(r.id), body);
      node(
        "p",
        [r.status, r.kind, r.region, dates(r), r.language, r.source].join(
          "　·　",
        ),
        body,
      );
      highlight(
        node("small", null, body),
        r.snippet,
        current.q.trim().split(/\s+/)[0],
      );
    }
    $("#prev").disabled = !page;
    $("#next").disabled = (page + 1) * d.pageSize >= d.count;
    $("#page").textContent =
      (d.count ? page + 1 : 0) + " / " + Math.ceil(d.count / d.pageSize);
    totals();
    draw();
  } catch (e) {
    if (id === seq) $("#total").textContent = e.message;
  }
}
function dates(d) {
  return d.year == null
    ? "年代未知"
    : d.year + (d.last != null && d.year !== d.last ? "–" + d.last : "");
}
form.onsubmit = (e) => {
  e.preventDefault();
  search();
};
form.onreset = () => {
  field("box").value = "";
  setTimeout(() => search());
};
form.onchange = (e) => {
  if (e.target.id === "era" && e.target.value) {
    field("date").value = "year";
    field("from").value = field("to").value = e.target.value;
  }
  if (e.target.tagName === "SELECT") search();
};
$("#prev").onclick = () => search(page - 1);
$("#next").onclick = () => search(page + 1);
$("#unpick").onclick = () => {
  selected.clear();
  for (const el of document.querySelectorAll("#results input"))
    el.checked = false;
  totals();
};
const canvas = $("#map"),
  ctx = canvas.getContext("2d");
function xy([x, y]) {
  return [((x + 180) * 1200) / 360, ((90 - y) * 600) / 180];
}
function line(points, area) {
  ctx.beginPath();
  for (const p of points) ctx.lineTo(...xy(p));
  if (area) ctx.fill();
  ctx.stroke();
}
function geometry(g) {
  if (!g) return;
  if (g.type === "LineString") line(g.coordinates, false);
  if (g.type === "MultiLineString")
    g.coordinates.forEach((v) => line(v, false));
  if (g.type === "Polygon") line(g.coordinates[0], true);
  if (g.type === "MultiPolygon") g.coordinates.forEach((v) => line(v[0], true));
}
function draw(box) {
  if (!data || $("#mapPanel").hidden) return;
  ctx.clearRect(0, 0, 1200, 600);
  ctx.fillStyle = "#c5d7cc";
  ctx.strokeStyle = "#eff6f0";
  ctx.lineWidth = 1;
  for (const ring of world) line(ring, true);
  ctx.fillStyle = "#367f8188";
  for (const p of data.dots) {
    const [x, y] = xy(p);
    ctx.fillRect(x - 1, y - 1, 3, 3);
  }
  ctx.fillStyle = "#c1662844";
  ctx.strokeStyle = "#ac4914";
  ctx.lineWidth = 2;
  for (const r of data.rows) {
    geometry(r.geometry);
    if (r.lon != null) {
      ctx.beginPath();
      ctx.arc(...xy([r.lon, r.lat]), 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (!box && current.box) box = current.box.split(",").map(Number);
  if (box) {
    const [w, s, e, n] = box,
      [x, y] = xy([w, n]),
      [u, v] = xy([e, s]);
    ctx.strokeStyle = "#214e99";
    if (w > e) {
      ctx.strokeRect(x, y, 1200 - x, v - y);
      ctx.strokeRect(0, y, u, v - y);
    } else ctx.strokeRect(x, y, u - x, v - y);
  }
  $("#legend").textContent =
    "点击地点附近或拖动框选。橙色显示本页点、线与区域，青色显示" +
    (data.truncated ? "前 5,000 个" : "全部") +
    "匹配位置。概略示意，精度见详情。";
}
function position(e) {
  let r = canvas.getBoundingClientRect();
  return [
    Math.max(-180, Math.min(180, ((e.clientX - r.left) * 360) / r.width - 180)),
    Math.max(-90, Math.min(90, 90 - ((e.clientY - r.top) * 180) / r.height)),
  ];
}
let origin;
function boxAt(e) {
  const [x, y] = origin,
    [u, v] = position(e);
  let a = Math.min(x, u),
    b = Math.max(x, u),
    s = Math.min(y, v),
    n = Math.max(y, v);
  if (b - a < 0.1 && n - s < 0.1) {
    a = Math.max(-180, a - 1);
    b = Math.min(180, b + 1);
    s = Math.max(-90, s - 1);
    n = Math.min(90, n + 1);
  }
  return $("#wrap").checked ? [b, s, a, n] : [a, s, b, n];
}
canvas.onpointerdown = (e) => {
  origin = position(e);
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (origin) draw(boxAt(e));
};
canvas.onpointercancel = () => (origin = null);
canvas.onpointerup = (e) => {
  if (origin) {
    field("box").value = boxAt(e)
      .map((v) => v.toFixed(4))
      .join(",");
    origin = null;
    search();
  }
};
$("#toggle").onclick = async () => {
  $("#mapPanel").hidden = !$("#mapPanel").hidden;
  if (!world.length) world = await get("world");
  draw();
};
$("#clearBox").onclick = () => {
  field("box").value = "";
  search();
};

function citation(d, extra = "") {
  return [d.source, d.title, "版本 " + d.version, d.locator, extra, d.id, d.url]
    .filter(Boolean)
    .join(" · ");
}
function copyButton(parent, text) {
  const b = button(
    "复制引用",
    async () => {
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = "已复制";
      } catch {
        node("pre", text, parent);
      }
    },
    parent,
  );
  b.className = "link";
}
function section(title, content) {
  const d = node("details", null, article);
  node("summary", title, d);
  node("pre", content, d);
}
function table(d) {
  const rows = d.table;
  if (!rows?.length) return;
  node("h3", "数据表" + (d.unit ? " · " + d.unit : ""), article);
  if (d.definition) node("p", d.definition.description, article);
  const values = rows
    .slice(1)
    .filter(
      (r) =>
        r[1] != null &&
        String(r[1]).trim() !== "" &&
        Number.isFinite(+r[1]) &&
        Number.isFinite(+r[0]),
    );
  if (values.length > 1) {
    const c = node("canvas", null, article);
    c.width = 800;
    c.height = 190;
    c.setAttribute("aria-label", "趋势图");
    const g = c.getContext("2d"),
      ys = values.map((r) => +r[1]),
      xs = values.map((r) => +r[0]),
      a = Math.min(...ys),
      b = Math.max(...ys),
      s = Math.min(...xs),
      e = Math.max(...xs);
    g.strokeStyle = "#176452";
    g.fillStyle = "#176452";
    g.lineWidth = 2;
    g.font = "14px sans-serif";
    g.fillText(String(b), 0, 16);
    g.fillText(String(a), 0, 155);
    values
      .sort((a, b) => a[0] - b[0])
      .forEach(([yr, val], i) => {
        const x = 105 + ((yr - s) * 650) / (e - s || 1),
          y = 150 - ((val - a) * 135) / (b - a || 1);
        g.lineTo(x, y);
        g.fillRect(x - 3, y - 3, 6, 6);
        if (i % Math.ceil(values.length / 10) === 0)
          g.fillText(yr, x - 12, 180);
      });
    g.stroke();
  }
  const t = node("table", null, node("div", null, article));
  const source = node(
    "pre",
    "选择数值查看原表位置与脚注。legacy 为历史沿用值，不能推定为直接观测。",
    article,
  );
  rows.forEach((row, i) => {
    const tr = node("tr", null, t);
    row.forEach((v, j) => {
      const cell = node(i ? "td" : "th", null, tr);
      if (i && j === 1 && v != null)
        button(
          String(v),
          () => {
            source.textContent = citation(
              d,
              "第 " + (i + 1) + " 行 · " + row.join(" · "),
            );
            copyButton(source, source.textContent);
          },
          cell,
        ).className = "link";
      else cell.textContent = v ?? "缺失";
    });
  });
  copyButton(article, citation(d, "数据表"));
}
function compare(history) {
  if (history.length < 2) return;
  node("h3", "版本对照", article);
  const a = node("select", null, article),
    b = node("select", null, article),
    diff = node("pre", null, article);
  for (const e of [a, b])
    history.forEach((d, i) => e.add(new Option("版本 " + d.version, i)));
  a.value = "1";
  function update() {
    const old = history[a.value],
      now = history[b.value],
      lines = [];
    for (const k of Object.keys(now))
      if (
        ![
          "sha256",
          "size",
          "created",
          "version",
          "filename",
          "reason",
        ].includes(k) &&
        now[k] !== old[k]
      ) {
        const change =
          !old[k] && old[k] !== 0
            ? "新增"
            : !now[k] && now[k] !== 0
              ? "删除"
              : "修订";
        lines.push(
          change +
            " · " +
            (labels[k] ||
              {
                title: "标题",
                text: "正文",
                table: "数据表",
                year: "年份",
                aliases: "别名",
              }[k] ||
              k) +
            "\n− " +
            (old[k] ?? "") +
            " \n+ " +
            (now[k] ?? ""),
        );
      }
    diff.textContent = [
      old.reason,
      now.reason,
      lines.join("\n\n") || "公开字段无差异",
    ]
      .filter(Boolean)
      .join("\n");
  }
  a.onchange = b.onchange = update;
  update();
}
async function openDoc(key) {
  const seq = ++detailSeq,
    dialog = $("#detail");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  article.textContent = "正在读取…";
  try {
    const { doc: d, history, related } = await get("detail", { id: key });
    if (seq !== detailSeq) return;
    article.replaceChildren();
    node("h2", d.title, article);
    node(
      "p",
      [
        d.kind,
        d.region,
        dates(d),
        d.issued ? "出版 " + d.issued : "",
        d.language,
        d.status,
      ]
        .filter(Boolean)
        .join(" · "),
      article,
    );
    if (d.aliases) node("p", "原名与别名　" + d.aliases, article);
    if (d.objects) node("p", "关联对象　" + d.objects, article);
    if (d.lon != null)
      node(
        "p",
        "经度 " +
          d.lon +
          "　纬度 " +
          d.lat +
          "　" +
          (d.precision || "精度未知"),
        article,
      );
    node("p", citation(d), article);
    copyButton(article, citation(d));
    node("p", d.terms, article);
    if (/^https?:\/\//i.test(d.url)) {
      const link = node("a", "访问来源 / 获取原表", article);
      link.href = d.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    if (d.access === "catalog")
      node("p", "仅有目录，原件与正文未授权提供。请向来源机构查阅。", article);
    if (d.access === "text")
      node("p", "仅提供授权文字或数据，原件不可下载。", article);
    if (d.access === "file") {
      const url = "/original?id=" + encodeURIComponent(d.id);
      node("p", null, article);
      node("a", "下载原件 · " + d.filename, article).href = url;
      if (/\.(png|jpe?g|webp)$/i.test(d.filename))
        node("img", null, article).src = url + "&preview=1";
      if (/\.txt$/i.test(d.filename)) {
        const el = node("details", null, article);
        node("summary", "原件预览", el);
        el.ontoggle = async () => {
          if (el.open && !el.querySelector("pre")) {
            const r = await fetch(url + "&preview=1");
            node("pre", r.ok ? await r.text() : "原件已不可用", el);
          }
        };
      }
    }
    if (d.text) {
      node("h3", "已校对文字", article);
      const pages = d.text.split("\f"),
        sel = node("select", null, article),
        body = node("div", null, article);
      pages.forEach((p, i) =>
        sel.add(
          new Option("第 " + (i + 1) + " 页 · " + p.trim().slice(0, 30), i),
        ),
      );
      const hit =
        current.q
          .trim()
          .split(/\s+/)
          .find((v) => d.text.toLowerCase().includes(v.toLowerCase())) || "";
      sel.value = String(
        pages.findIndex((v) => v.toLowerCase().includes(hit.toLowerCase())),
      );
      sel.onchange = () => {
        body.replaceChildren();
        pages[sel.value].split(/\n\s*\n/).forEach((p, i) => {
          const el = node("pre", null, body);
          highlight(el, p, hit);
          copyButton(
            body,
            citation(
              d,
              sel.options[sel.selectedIndex].text.split(" · ")[0] +
                " 第 " +
                (i + 1) +
                " 段",
            ),
          );
        });
      };
      sel.onchange();
      if (hit) body.querySelector("mark")?.scrollIntoView({ block: "center" });
    }
    table(d);
    if (d.observations?.length) {
      const grouped = new Map();
      for (const r of d.observations) {
        if (!grouped.has(r.year)) grouped.set(r.year, new Set());
        if (r.value != null) grouped.get(r.year).add(r.value);
      }
      const conflicts = [...grouped]
        .filter(([, values]) => values.size > 1)
        .map(([yr]) => yr);
      if (conflicts.length)
        node(
          "p",
          "以下年份存在不同数值，请逐条核对口径与脚注　" + conflicts.join("、"),
          article,
        );
      section(
        "全部来源与各年原始记录",
        d.observations
          .map((r) =>
            [r.year, r.source, r.value ?? "缺失", r.kind, r.note].join(" · "),
          )
          .join("\n"),
      );
    }
    compare(history);
    if (d.definition || d.properties)
      section(
        "核对出处、原始属性与使用条款",
        JSON.stringify(d.definition || d.properties, null, 2),
      );
    if (related.length) {
      node("h3", "相关对象、其他来源与资料", article);
      const ul = node("ul", null, article);
      for (const r of related)
        button(
          [r.title, r.region, r.kind, r.source].join(" · "),
          () => openDoc(r.id),
          node("li", null, ul),
        ).className = "link";
    }
    if (d.region)
      button(
        "浏览同地区资料",
        () => {
          dialog.close();
          form.reset();
          field("region").add(new Option(d.region, d.region, true, true));
          field("region").value = d.region;
        },
        article,
      );
  } catch (e) {
    article.textContent = e.message;
  }
}
$("#close").onclick = () => $("#detail").close();
async function preview() {
  const id = ++previewSeq,
    save = $("#save"),
    el = $("#estimate");
  save.hidden = true;
  el.textContent = "正在核对选集…";
  const q =
    $("#scope").value === "all"
      ? { ...current }
      : { ids: JSON.stringify([...selected]) };
  q.mode = $("#mode").value;
  try {
    const d = await get("preview", q);
    if (id !== previewSeq) return;
    el.textContent =
      d.count +
      " 条目录，另含 " +
      d.files +
      " 项可用内容，预计约 " +
      Math.ceil(d.size / 1024).toLocaleString() +
      " KB（未压缩粗估）。受限或无相应内容 " +
      d.restricted +
      " 项，仅保留目录。" +
      d.blocked.join("、") +
      (d.restricted > d.blocked.length ? " 等" : "");
    if (d.available.length)
      node(
        "span",
        "　可用文件 " +
          d.available.join("、") +
          (d.files > d.available.length ? " 等" : ""),
        el,
      );
    save.href = "/download?" + new URLSearchParams({ ...q, token: d.token });
    save.hidden = !d.count;
  } catch (e) {
    el.textContent = e.message;
  }
}
$("#batch").onclick = () => {
  $("#scope").value = selected.size ? "picked" : "all";
  $("#export").showModal();
  preview();
};
$("#scope").onchange = $("#mode").onchange = preview;
$("#dismiss").onclick = () => $("#export").close();
search();
