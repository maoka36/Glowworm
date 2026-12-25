/* -*- coding: utf-8 -*-
 * 开篇知识导图：节点按层排布，连线按实际位置绘制，亮度随掌握度变化。
 * 选中一个节点后，只突出它的连线，并把关系读成完整的句子。
 */
(function () {
  "use strict";

  const LEVELS = {
    new: "未开始", learning: "学习中", familiar: "初步掌握", solid: "稳固", fading: "该复习了"
  };

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 节点本身是按钮，标签里不能再嵌术语按钮，只保留文字和公式
  const plain = (s) => String(s == null ? "" : s).replace(/\[\[|\]\]|==|!!/g, "").trim();

  function topicOf(node, topics) {
    const byId = (id) => id && topics.find((t) => t.id === id);
    const label = plain(node.label);
    return byId(node.topic_id) || byId(node.id) || (label && topics.find((t) => plain(t.title) === label)) || null;
  }

  /* 按依赖深度分行；有环也会停下来 */
  function depthRows(nodes, allEdges) {
    const depth = new Map(nodes.map((n) => [n.id, 0]));
    const edges = allEdges.filter((e) => depth.has(e.from) && depth.has(e.to));
    for (let i = 1; i < nodes.length; i += 1) {
      let moved = false;
      edges.forEach((e) => {
        const next = depth.get(e.from) + 1;
        if (e.from !== e.to && next > depth.get(e.to) && next < nodes.length) { depth.set(e.to, next); moved = true; }
      });
      if (!moved) break;
    }
    const used = [...new Set(depth.values())].sort((a, b) => a - b);
    return used.map((d) => ({ nodes: nodes.filter((n) => depth.get(n.id) === d) }));
  }

  /* 把相连的节点排到相近的水平位置，减少交叉 */
  function untangle(layers, edges) {
    const place = new Map();
    const index = (layer) => layer.nodes.forEach((n, i) => place.set(n.id, (i + 0.5) / layer.nodes.length));
    layers.forEach(index);
    const sortBy = (layer, neighbours) => {
      const score = new Map(layer.nodes.map((n) => {
        const near = neighbours(n.id).filter((id) => place.has(id) && !layer.nodes.some((m) => m.id === id));
        return [n.id, near.length ? near.reduce((sum, id) => sum + place.get(id), 0) / near.length : place.get(n.id)];
      }));
      layer.nodes = layer.nodes.map((n, i) => [n, i]).sort((a, b) => score.get(a[0].id) - score.get(b[0].id) || a[1] - b[1]).map((x) => x[0]);
      index(layer);
    };
    const into = (id) => edges.filter((e) => e.to === id).map((e) => e.from);
    const outOf = (id) => edges.filter((e) => e.from === id).map((e) => e.to);
    layers.slice(1).forEach((l) => sortBy(l, into));
    layers.slice(0, -1).reverse().forEach((l) => sortBy(l, outOf));
  }

  function build(map, topics) {
    const seen = new Set();
    const nodes = ((map && map.nodes) || []).filter((n) => n && n.id != null && !seen.has(String(n.id)) && seen.add(String(n.id)))
      .map((n) => ({ id: String(n.id), label: plain(n.label || n.id), group: plain(n.group), topic: topicOf(n, topics || []) }));
    const edges = ((map && map.edges) || []).filter((e) => e && seen.has(String(e.from)) && seen.has(String(e.to)))
      .map((e) => ({ from: String(e.from), to: String(e.to), label: plain(e.label) }));
    const names = [...new Set(nodes.map((n) => n.group))];
    const layers = names.length > 1
      ? names.map((name) => ({ name: name || "其他", rows: depthRows(nodes.filter((n) => n.group === name), edges) }))
      : [{ name: "", rows: depthRows(nodes, edges) }];
    untangle(layers.flatMap((l) => l.rows), edges);
    return { nodes, edges, layers };
  }

  const levelOf = (n) => (n.topic ? ((n.topic.mastery || {}).level || "new") : "none");

  function render(container, options) {
    const { map, topics, fmt, activeTopicId, onOpenTopic, onSelect } = options;
    const graph = build(map, topics);
    if (!graph.nodes.length) { container.innerHTML = ""; return; }
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const withTopic = graph.nodes.filter((n) => n.topic);
    const lit = withTopic.filter((n) => ["familiar", "solid"].includes(levelOf(n))).length;
    let selected = byId.has(options.selectedId) ? options.selectedId
      : (withTopic.find((n) => n.topic.id === activeTopicId) || withTopic.find((n) => !["familiar", "solid"].includes(levelOf(n))) || graph.nodes[0]).id;

    container.innerHTML = `
      <div class="kmap">
        <div class="kmap-head">
          <span>${withTopic.length ? `已点亮 <strong>${lit}</strong> / ${withTopic.length}` : "点一个知识点，看它和谁相连"}</span>
          ${withTopic.length ? `<span class="kmap-legend">
            <span><i class="kmap-dot" data-level="new"></i>未开始</span>
            <span><i class="kmap-dot" data-level="learning"></i>学习中</span>
            <span><i class="kmap-dot" data-level="solid"></i>已掌握</span>
            <span><i class="kmap-dot" data-level="fading"></i>该复习了</span>
          </span>` : ""}
        </div>
        <div class="kmap-stage">
          <svg class="kmap-lines" aria-hidden="true"></svg>
          ${graph.layers.map((layer) => `
            <div class="kmap-layer">
              ${layer.name ? `<span class="kmap-layer-name">${esc(layer.name)}</span>` : ""}
              ${layer.rows.map((row) => `<div class="kmap-row">
                ${row.nodes.map((n) => `
                  <button type="button" class="kmap-node" data-node="${esc(n.id)}" aria-pressed="false"
                    aria-label="${esc(n.label)}${n.topic ? `，${LEVELS[levelOf(n)] || ""}` : ""}">
                    <i class="kmap-dot" data-level="${levelOf(n)}"></i><span>${fmt(n.label)}</span>
                  </button>`).join("")}
              </div>`).join("")}
            </div>`).join("")}
          <div class="kmap-tags" aria-hidden="true"></div>
        </div>
        <div class="kmap-detail" aria-live="polite"></div>
      </div>`;

    const stage = container.querySelector(".kmap-stage");
    const svg = container.querySelector(".kmap-lines");
    const tags = container.querySelector(".kmap-tags");
    const detail = container.querySelector(".kmap-detail");
    const buttons = new Map([...container.querySelectorAll("[data-node]")].map((b) => [b.getAttribute("data-node"), b]));

    function draw() {
      const base = stage.getBoundingClientRect();
      if (!base.width) return;
      const boxes = new Map([...buttons].map(([id, b]) => {
        const r = b.getBoundingClientRect();
        return [id, { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top, x: (r.left + r.right) / 2 - base.left }];
      }));
      svg.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
      const lines = [];
      const labels = [];
      graph.edges.forEach((e) => {
        if (e.from === e.to) return;
        const a = boxes.get(e.from);
        const b = boxes.get(e.to);
        const on = e.from === selected || e.to === selected;
        let y1 = a.b, y2 = b.t - 5, c1, c2;
        if (b.t >= a.b) { c1 = y1 + (y2 - y1) * 0.5; c2 = y2 - (y2 - y1) * 0.5; }
        else if (b.b <= a.t) { y1 = a.t; y2 = b.b + 5; c1 = y1 - (y1 - y2) * 0.5; c2 = y2 + (y1 - y2) * 0.5; }
        else { y2 = b.b + 5; c1 = y1 + 24; c2 = y2 + 24; } // 同一行：从下方绕过去
        // 中途会从别的节点背后穿过时，从较近的一侧绕开
        let bow = 0;
        const blocked = [...boxes.values()].filter((o) => {
          if (o === a || o === b || o.t < Math.min(y1, y2) || o.b > Math.max(y1, y2)) return false;
          const x = a.x + (b.x - a.x) * ((o.t + o.b) / 2 - y1) / (y2 - y1);
          return x > o.l - 6 && x < o.r + 6;
        });
        if (blocked.length) {
          const mid = (a.x + b.x) / 2;
          const left = Math.min(...blocked.map((o) => o.l)) - 10;
          const right = Math.max(...blocked.map((o) => o.r)) + 10;
          const side = left < 6 || (right < base.width - 6 && right - mid < mid - left) ? right : left;
          bow = (Math.max(6, Math.min(base.width - 6, side)) - mid) * 4 / 3;
        }
        lines.push([on, `<path class="${on ? "on" : ""}" d="M${a.x} ${y1}C${a.x + bow} ${c1} ${b.x + bow} ${c2} ${b.x} ${y2}" marker-end="url(#kmap-arrow${on ? "-on" : ""})"/>`]);
        if (on && e.label) labels.push({ text: e.label, x: (a.x + b.x) / 2 + bow * 0.75, y: (y1 + 3 * c1 + 3 * c2 + y2) / 8 });
      });
      const arrow = (id, cls) => `<marker id="${id}" class="${cls}" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1 1L7 4L1 7Z"/></marker>`;
      svg.innerHTML = `<defs>${arrow("kmap-arrow", "")}${arrow("kmap-arrow-on", "on")}</defs>${lines.sort((p, q) => p[0] - q[0]).map((l) => l[1]).join("")}`;

      // 线上的关系词：放不下（会压住节点或别的词）就不放，下方的句子里都有
      tags.innerHTML = labels.map((t) => `<span style="left:${t.x}px;top:${t.y}px">${fmt(t.text)}</span>`).join("");
      const taken = [...boxes.values()];
      [...tags.children].forEach((el) => {
        const r = el.getBoundingClientRect();
        const box = { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top };
        const clash = box.l < 0 || box.r > base.width || taken.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t);
        if (clash) el.remove(); else taken.push(box);
      });
    }

    function select(id) {
      selected = id;
      const node = byId.get(id);
      const mine = graph.edges.filter((e) => e.from === id || e.to === id);
      const near = new Set(mine.flatMap((e) => [e.from, e.to]));
      buttons.forEach((b, nid) => {
        b.setAttribute("aria-pressed", String(nid === id));
        b.classList.toggle("is-far", nid !== id && !near.has(nid));
      });
      const m = node.topic && node.topic.mastery;
      detail.innerHTML = `
        <div class="kmap-detail-main">
          <strong>${fmt(node.label)}</strong>
          ${node.topic ? `<span class="kmap-status">${LEVELS[levelOf(node)]}${m && m.total ? ` · 做过 ${m.seen}/${m.total} 题` : ""}</span>` : ""}
          ${mine.length ? `<ul>${mine.map((e) => `<li>${fmt(byId.get(e.from).label)} <em>${e.label ? fmt(e.label) : "→"}</em> ${fmt(byId.get(e.to).label)}</li>`).join("")}</ul>` : ""}
        </div>
        ${node.topic ? `<button type="button" class="btn-primary kmap-open">${m && m.seen ? "继续练这一节" : "去练这一节"}</button>` : ""}`;
      const open = detail.querySelector(".kmap-open");
      if (open) open.onclick = () => onOpenTopic(node.topic.id);
      draw();
    }

    buttons.forEach((b, id) => { b.onclick = () => { select(id); if (onSelect) onSelect(id); }; });
    select(selected);
    if (window.ResizeObserver) new ResizeObserver(draw).observe(stage);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  }

  window.ReviewKnowledgeMap = { render, build };
})();
