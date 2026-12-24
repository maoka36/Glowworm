/* -*- coding: utf-8 -*-
 * ============================================================================
 * 萤窗 Glowworm · 双盲盒抽卡弹窗控制器（玩偶盲盒 / 语音配饰盲盒）
 * ----------------------------------------------------------------------------
 * - 平时章节直接出题不打断；学习获得的抽卡次数随时可在本弹窗中抽取
 * - 复用现有 3D WebGL 卡面组件（ReviewCard3D）呈现盲盒开箱仪式感
 * - 支持：单抽、保底进度显示、3 萤火碎片兑换 1 抽、配饰/语音一键佩戴、自由预览开关
 * ============================================================================
 */
(function () {
  "use strict";

  let activeFilter = "all"; // 图鉴筛选："all" | "mascot" | "accessory" | "voice"
  let activeModel = null;
  let drawBusy = false;
  let unboxTimer = null;
  let latestResult = null;
  let deps = {
    getState: () => null,
    postJSON: async () => ({ ok: false }),
    savePrefs: async () => ({ ok: false }),
    toast: () => {},
    onWalletChanged: () => {}
  };

  function close3D() {
    clearTimeout(unboxTimer);
    unboxTimer = null;
    if (activeModel) {
      try { activeModel.destroy(); } catch (_) {}
      activeModel = null;
    }
  }

  function currentWallet() {
    const st = deps.getState();
    return (st && st.prefs && st.prefs.gacha_wallet) || {
      tickets: 1,
      shards: 0,
      total_draws: 0,
      pity_sr_count: 0,
      pity_ssr_count: 0,
      pity_hidden_count: 0,
      unlocked_mascots: ["mochi-cat"],
      unlocked_voices: [],
      unlocked_accessories: [],
      equipped_accessory: "",
      equipped_voice: ""
    };
  }

  function currentBalance() {
    const st = deps.getState();
    return (st && st.gacha_balance) || {
      large_unit_threshold: 15,
      chapter_clear_large: 3,
      chapter_clear_small: 2,
      streak_trigger: 3,
      streak_reward: 2,
      teach_pass_reward: 3,
      final_clear_reward: 5,
      shards_to_ticket: 3,
      pity_sr: 4,
      pity_ssr: 10,
      pity_hidden: 20
    };
  }

  function isFreePreview() {
    const st = deps.getState();
    return !!(st && st.prefs && st.prefs.free_preview_gacha);
  }

  function rarityDisplay(rarity) {
    const map = (window.ReviewGachaRegistry && window.ReviewGachaRegistry.RARITY_LABELS) || {};
    return map[rarity] || rarity || "R";
  }

  function buildCardStamp(item) {
    const kindEn = !item.type ? "COMPANION MASCOT" : "MASCOT ACCESSORY";
    const rankLabel = rarityDisplay(item.rarity);
    return {
      badge: rankLabel,
      title: item.name || item.id,
      subtitle: `${item.rarity === "HIDDEN" ? "PRISM HIDDEN" : item.rarity} · ${kindEn}`,
      footer: item.rarity === "HIDDEN" ? "✦ 萤窗限定隐藏款 ✦" : "GLOWWORM COLLECTION"
    };
  }

  function renderOddsTable(reg, bal) {
    const body = document.getElementById("gachaOddsBody");
    if (!body || !reg) return;
    const notes = {
      HIDDEN: `${bal.pity_hidden || 20} 抽必出 · 全息幻彩 3D 箔卡`,
      SSR:    `${bal.pity_ssr || 10} 抽大保底 · 炫彩流金 3D 箔卡`,
      SR:     `${bal.pity_sr || 4} 抽小保底 · 极光镀银 3D 箔卡`,
      S:      "翠金箔边精良款",
      R:      "素雅暖银常规款"
    };
    const rows = reg.computeEffectiveOdds
      ? reg.computeEffectiveOdds("all", bal)
      : ["HIDDEN","SSR","SR","S","R"].map((key) => ({ key, present: true, basePct: (reg.RARITY_WEIGHTS[key] || 0), effectivePct: (reg.RARITY_WEIGHTS[key] || 0) }));
    const fmtPct = (v) => v.toFixed(1).replace(/\.0$/, "") + "%";
    body.innerHTML = `
      <div class="odds-head-row">
        <span>等级</span><span>基础</span><span>含保底</span><span>说明</span>
      </div>
      <div class="odds-list">
        ${rows.filter((r) => r.present).map((r) => `
          <div class="odds-row">
            <span class="rarity-badge rarity-${r.key}">${rarityDisplay(r.key)}</span>
            <span class="odds-pct">${fmtPct(r.basePct)}</span>
            <span class="odds-pct is-eff">${fmtPct(r.effectivePct)}</span>
            <span class="odds-note">${notes[r.key] || ""}</span>
          </div>
        `).join("")}
      </div>
      <p class="odds-footnote">注：已合并为统一综合盲盒；隐藏款与 SSR 100% 为角色玩偶；SR/S/R 档位按类目分桶保底（玩偶 72% / 挂饰配饰 28%）；未拥有物品享 1.8× 防歪加权；重复物品转 1 枚萤火碎片（${bal.shards_to_ticket || 3} 碎片换 1 抽），抽中角色可提升好感度（上限 3）。</p>
    `;
  }

  /**
   * 盲盒立体开箱动画：摇晃蓄力 -> 盒缝溢光（按稀有度变色，隐藏款七彩流光）-> 盒盖弹开 + 萤火光粒爆散 -> 衔接 3D 贴字箔卡！
   */
  function playBlindBoxUnbox(item, poolKey, onComplete) {
    const revealHost = document.getElementById("gachaRevealStage");
    const animBox = document.getElementById("gachaUnboxAnim");
    const canvasHost = revealHost && revealHost.querySelector(".gacha-reveal-canvas");
    const labelEl = document.getElementById("gachaRevealLabel");
    const flipBtn = document.getElementById("gachaRevealFlipBtn");
    const resetBtn = document.getElementById("gachaRevealResetBtn");
    const skipBtn = document.getElementById("gachaSkipRevealBtn");
    const noMotion = document.documentElement.classList.contains("no-motion");

    if (!revealHost || !animBox || noMotion) {
      if (animBox) animBox.classList.add("hidden");
      if (canvasHost) canvasHost.classList.remove("hidden");
      showInteractive3D(item, false, onComplete);
      return;
    }

    close3D();
    revealHost.classList.remove("hidden");
    if (canvasHost) canvasHost.classList.add("hidden");
    if (flipBtn) flipBtn.hidden = true;
    if (resetBtn) resetBtn.hidden = true;
    if (labelEl) {
      labelEl.textContent = "✦ 萤窗盲盒正在拆封中…";
    }

    const tier = item.rarity || "R";
    const boxIcon = !item.type ? "✦" : (item.type === "accessory" ? "🎀" : "🎙️");
    const sparks = Array.from({ length: 12 }, (_, i) => {
      const ang = (i * 30) * Math.PI / 180;
      const dist = 76 + (i % 3) * 24;
      const tx = Math.round(Math.cos(ang) * dist);
      const ty = Math.round(Math.sin(ang) * dist);
      return `<span class="unbox-spark" style="--tx:${tx}px;--ty:${ty}px;--d:${(i % 4) * 0.04}s"></span>`;
    }).join("");

    animBox.className = `gacha-unbox-anim is-tier-${tier} phase-shake`;
    animBox.innerHTML = `
      <div class="unbox-aura"></div>
      <div class="unbox-sparks">${sparks}</div>
      <div class="unbox-cube">
        <div class="unbox-lid">
          <div class="unbox-ribbon-bow"></div>
        </div>
        <div class="unbox-seam-glow"></div>
        <div class="unbox-body">
          <span class="unbox-emblem">${boxIcon}</span>
          <span class="unbox-brand">GLOWWORM</span>
        </div>
      </div>
      <div class="unbox-beam"></div>
    `;
    animBox.classList.remove("hidden");
    window.ReviewAudio?.play(tier === "HIDDEN" ? "gacha_hidden" : "gacha_open");

    let finished = false;
    const enter3D = (dealCard) => {
      if (finished) return;
      finished = true;
      clearTimeout(unboxTimer);
      unboxTimer = null;
      animBox.classList.add("hidden");
      if (canvasHost) canvasHost.classList.remove("hidden");
      if (flipBtn) flipBtn.hidden = false;
      if (resetBtn) resetBtn.hidden = false;
      showInteractive3D(item, dealCard, onComplete);
    };

    if (skipBtn) {
      skipBtn.textContent = "跳过开箱动画";
      skipBtn.onclick = () => enter3D(false);
    }

    // 阶段 1 (0~720ms) 摇晃蓄力 -> 阶段 2 (720~1420ms) 盒盖弹开与光柱爆散 -> 阶段 3 进入 3D 箔卡展示
    unboxTimer = setTimeout(() => {
      if (finished) return;
      animBox.classList.remove("phase-shake");
      animBox.classList.add("phase-open");
      if (labelEl) {
        labelEl.textContent = tier === "HIDDEN"
          ? "🌈 幻彩光柱爆发！！触发稀有隐藏款！！"
          : tier === "SSR"
            ? "✨ 金色极光迸发！SSR 现身！"
            : `✦ 盲盒已开启 · ${rarityDisplay(tier)} 闪耀登场！`;
      }
      unboxTimer = setTimeout(() => enter3D(true), 760);
    }, 720);
  }

  function showInteractive3D(item, deal, onDealt) {
    const revealHost = document.getElementById("gachaRevealStage");
    const animBox = document.getElementById("gachaUnboxAnim");
    const canvasHost = revealHost && revealHost.querySelector(".gacha-reveal-canvas");
    if (animBox) animBox.classList.add("hidden");
    if (canvasHost) canvasHost.classList.remove("hidden");
    const flipBtn = document.getElementById("gachaRevealFlipBtn");
    const resetBtn = document.getElementById("gachaRevealResetBtn");
    if (flipBtn) flipBtn.hidden = false;
    if (resetBtn) resetBtn.hidden = false;
    if (!revealHost || !window.ReviewCard3D || !window.ReviewCardArt) {
      if (onDealt) onDealt();
      return;
    }
    close3D();
    revealHost.classList.remove("hidden");
    const stageInner = revealHost.querySelector(".gacha-reveal-canvas");
    if (stageInner) stageInner.replaceChildren();
    const labelEl = document.getElementById("gachaRevealLabel");
    if (labelEl) {
      labelEl.textContent = `${rarityDisplay(item.rarity)} · ${item.name}（拖动旋转 · 点翻面查看背面）`;
    }
    const stamp = buildCardStamp(item);
    try {
      const pattern = window.ReviewCardArt.mix(item.id, item.plate || "sky", "auto");
      activeModel = window.ReviewCard3D.mount(stageInner, item.rarity, {
        ...pattern,
        stamp,
        onLoss: () => {
          close3D();
          revealHost.classList.add("hidden");
          if (onDealt) onDealt();
        }
      });
      const flipBtn = document.getElementById("gachaRevealFlipBtn");
      const resetBtn = document.getElementById("gachaRevealResetBtn");
      const closeBtn = document.getElementById("gachaSkipRevealBtn");
      if (flipBtn) flipBtn.onclick = () => activeModel && activeModel.flip();
      if (resetBtn) resetBtn.onclick = () => activeModel && activeModel.reset();
      if (closeBtn) {
        closeBtn.textContent = deal ? "跳过动画" : "收起 3D 卡";
        closeBtn.onclick = () => {
          if (deal && onDealt) {
            const cb = onDealt;
            onDealt = null;
            cb();
          } else {
            close3D();
            revealHost.classList.add("hidden");
          }
        };
      }
      if (deal) {
        if (activeModel.flat || document.documentElement.classList.contains("no-motion")) {
          if (closeBtn) closeBtn.textContent = "收起 3D 卡";
          if (onDealt) { const cb = onDealt; onDealt = null; cb(); }
          return;
        }
        window.ReviewAudio?.play("gacha_gold");
        let safety = setTimeout(() => {
          if (closeBtn) closeBtn.textContent = "收起 3D 卡";
          if (onDealt) { const cb = onDealt; onDealt = null; cb(); }
        }, 1900);
        activeModel.show(item.rarity, true, () => {
          clearTimeout(safety);
          if (closeBtn) closeBtn.textContent = "收起 3D 卡";
          if (onDealt) { const cb = onDealt; onDealt = null; cb(); }
        }, pattern.plate, stamp);
      } else {
        activeModel.show(item.rarity, false, undefined, pattern.plate, stamp);
      }
    } catch (_) {
      close3D();
      revealHost.classList.add("hidden");
      if (onDealt) onDealt();
    }
  }

  function previewThumbHtml(item) {
    if (!item.type) {
      // 玩偶
      const m = window.ReviewMascots && window.ReviewMascots.MASCOTS[item.id];
      if (m && typeof m.render === "function") return `<div class="gacha-thumb">${m.render("happy")}</div>`;
      return `<div class="gacha-thumb gacha-thumb-icon">🐾</div>`;
    }
    if (item.type === "accessory") {
      if (item.overlayUrl) return `<div class="gacha-thumb"><img src="${item.overlayUrl}" alt="${item.name}" /></div>`;
      if (item.overlaySvg) return `<div class="gacha-thumb">${item.overlaySvg}</div>`;
      return `<div class="gacha-thumb gacha-thumb-icon">🎀</div>`;
    }
    return `<div class="gacha-thumb gacha-thumb-icon">${item.soundMode === "character_voice" ? "🎙️" : "🎵"}</div>`;
  }

  function renderModal() {
    const modal = document.getElementById("gachaBoxModal");
    if (!modal || modal.classList.contains("hidden")) return;

    const reg = window.ReviewGachaRegistry;
    if (!reg) return;
    const wallet = currentWallet();
    const bal = currentBalance();
    const freePrev = isFreePreview();

    const allItems = reg.getUnifiedPool ? reg.getUnifiedPool() : [...reg.MASCOT_POOL, ...reg.VOICE_ACCESSORY_POOL];
    const poolItems = activeFilter === "mascot"
      ? allItems.filter((it) => !it.type)
      : activeFilter === "accessory"
        ? allItems.filter((it) => it.type === "accessory")
        : activeFilter === "voice"
          ? allItems.filter((it) => it.type === "voice")
          : allItems;
    const ownedCount = poolItems.filter((it) => reg.isItemUnlocked(it, wallet, false)).length;
    const srLimit = Number(bal.pity_sr || 4);
    const ssrLimit = Number(bal.pity_ssr || 10);
    const hiddenLimit = Number(bal.pity_hidden || 20);
    const srNeed = Math.max(1, srLimit - Number(wallet.pity_sr_count || 0));
    const ssrNeed = Math.max(1, ssrLimit - Number(wallet.pity_ssr_count || 0));
    const hiddenNeed = Math.max(1, hiddenLimit - Number(wallet.pity_hidden_count || 0));

    document.getElementById("gachaTicketCount").textContent = String(wallet.tickets || 0);
    document.getElementById("gachaShardCount").textContent = `${wallet.shards || 0} / ${bal.shards_to_ticket}`;
    const pityEl = document.getElementById("gachaPityHint");
    if (pityEl) {
      pityEl.innerHTML = `
        <span class="pity-pill">小保底 SR+：还差 <strong>${srNeed}</strong>/${srLimit} 抽</span>
        <span class="pity-pill is-ssr">大保底 SSR+：还差 <strong>${ssrNeed}</strong>/${ssrLimit} 抽</span>
        <span class="pity-pill is-hidden">隐藏款保底：还差 <strong>${hiddenNeed}</strong>/${hiddenLimit} 抽</span>
      `;
    }

    const freeToggle = document.getElementById("gachaFreePreviewToggle");
    if (freeToggle) freeToggle.checked = freePrev;

    const exchBtn = document.getElementById("gachaExchangeBtn");
    if (exchBtn) {
      exchBtn.disabled = Number(wallet.shards || 0) < bal.shards_to_ticket;
      exchBtn.textContent = `${bal.shards_to_ticket} 碎片换 1 抽`;
    }

    document.querySelectorAll("#gachaPoolTabs [data-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === activeFilter);
    });

    const drawBtn = document.getElementById("gachaDrawOneBtn");
    if (drawBtn) {
      drawBtn.disabled = drawBusy || Number(wallet.tickets || 0) < 1;
      drawBtn.textContent = drawBusy ? "正在开启盲盒…" : "✦ 开启萤窗盲盒（消耗 1 抽）";
    }

    const rewardRuleEl = document.getElementById("gachaRuleSummary");
    if (rewardRuleEl) {
      rewardRuleEl.textContent =
        `获取方式：大单元通关 +${bal.chapter_clear_large}（小单元 +${bal.chapter_clear_small}）· 单章连对 ${bal.streak_trigger} 题 +${bal.streak_reward} · 模拟教 AI 过关 +${bal.teach_pass_reward} · 终章通关 +${bal.final_clear_reward}`;
    }
    renderOddsTable(reg, bal);

    const resultBox = document.getElementById("gachaResultCard");
    if (resultBox) {
      if (latestResult) {
        const it = latestResult.item;
        const badgeText = latestResult.duplicate
          ? `已拥有 · 转化为 +${latestResult.shardsGained} 萤火碎片`
          : "✨ NEW 新解锁！";
        const pityBanner = latestResult.pityTriggered === "hidden"
          ? `<span class="gacha-result-tag is-pity-hidden">🌈 触发 20 抽隐藏款保底！</span>`
          : latestResult.pityTriggered === "ssr"
            ? `<span class="gacha-result-tag is-pity-ssr">✨ 触发 10 抽大保底！</span>`
            : latestResult.pityTriggered === "sr"
              ? `<span class="gacha-result-tag is-pity-sr">✦ 触发 4 抽小保底！</span>`
              : "";
        const affBanner = latestResult.affinityTarget
          ? `<span class="gacha-result-tag is-affinity">${latestResult.affinityGained > 0 ? `♥ 好感度 +${latestResult.affinityGained}` : "♥ 好感度已满"}（${latestResult.affinityCurrent}/${latestResult.affinityMax}）</span>`
          : "";
        resultBox.classList.remove("hidden");
        resultBox.innerHTML = `
          <div class="gacha-result-inner">
            ${previewThumbHtml(it)}
            <div class="gacha-result-meta">
              <div class="gacha-result-top">
                <span class="rarity-badge rarity-${it.rarity}">${rarityDisplay(it.rarity)}</span>
                <strong>${it.name}</strong>
                <span class="gacha-result-tag ${latestResult.duplicate ? "is-dup" : "is-new"}">${badgeText}</span>
                ${affBanner}
                ${pityBanner}
              </div>
              <p>${it.tagline || ""}</p>
            </div>
          </div>
        `;
      } else {
        resultBox.classList.add("hidden");
      }
    }

    const grid = document.getElementById("gachaPoolGrid");
    const state = deps.getState();
    const activeMascotId = (state && state.prefs && state.prefs.mascot_id) || "mochi-cat";

    const filterLabel = activeFilter === "mascot" ? "玩偶图鉴"
      : activeFilter === "accessory" ? "配饰图鉴"
      : "盲盒全图鉴";
    grid.innerHTML = `
      <div class="gacha-pool-head">
        <span>${filterLabel}（已收集 ${ownedCount}/${poolItems.length}）</span>
        ${freePrev ? `<span class="gacha-preview-pill">自由预览已开启 · 全部可试用</span>` : ""}
      </div>
      <div class="gacha-items-grid">
        ${poolItems.map((it) => {
          const unlocked = reg.isItemUnlocked(it, wallet, freePrev);
          const reallyOwned = reg.isItemUnlocked(it, wallet, false);
          const isSecretConcealed = false;
          const isEquipped = !it.type
            ? activeMascotId === it.id
            : wallet.equipped_accessory === it.id;

          let actionHtml = `<span class="gacha-lock-label">🔒 盲盒解锁</span>`;
          let affPillHtml = "";
          if (!it.type && unlocked && reg.getMascotAffinity) {
            const aff = reg.getMascotAffinity(it.id, wallet, freePrev);
            affPillHtml = `<div class="gacha-affinity-pill ${aff.isMax ? "is-max" : ""}">♥ 好感 ${aff.current}/${aff.max} · ${aff.title}</div>`;
          }
          if (unlocked) {
            if (!it.type) {
              actionHtml = `
                <button class="choice-chip ${isEquipped ? "active" : ""}" data-gacha-use="${it.id}" data-gacha-kind="mascot">${isEquipped ? "陪伴中" : "换上陪伴"}</button>
                <button class="choice-chip" data-gacha-showcase="${it.id}" title="打开角色独立展柜">展柜</button>
                <button class="choice-chip" data-gacha-inspect="${it.id}" title="旋转赏析 3D 箔卡">3D 卡</button>
              `;
            } else {
              actionHtml = `
                <button class="choice-chip ${isEquipped ? "active" : ""}" data-gacha-use="${it.id}" data-gacha-kind="accessory">${isEquipped ? "卸下" : "给玩偶戴上"}</button>
                <button class="choice-chip" data-gacha-inspect="${it.id}" title="旋转赏析 3D 箔卡">3D 卡</button>
              `;
            }
          }

          const thumbHtml = isSecretConcealed
            ? `<div class="gacha-thumb gacha-secret-silhouette" aria-hidden="true"><span>?</span></div>`
            : previewThumbHtml(it);
          const dispName = isSecretConcealed ? "？？？" : it.name;
          const dispDesc = isSecretConcealed ? (it.secretHint || "神秘隐藏锁定款，开启盲盒抽中后解锁真容。") : (it.tagline || "");

          return `
            <article class="gacha-item-card is-tier-${it.rarity} ${unlocked ? "" : "is-locked"} ${isSecretConcealed ? "is-secret-locked" : ""}">
              <div class="gacha-item-top">
                <span class="rarity-badge rarity-${it.rarity}">${rarityDisplay(it.rarity)}</span>
                <span class="gacha-item-kind">${isSecretConcealed ? "隐藏锁定" : (!it.type ? "伴学玩偶" : "玩偶挂饰")}</span>
              </div>
              ${thumbHtml}
              <div class="gacha-item-name">${dispName}${!reallyOwned && freePrev ? " <em>试用</em>" : ""}</div>
              ${affPillHtml}
              <p class="gacha-item-desc">${dispDesc}</p>
              <div class="gacha-item-foot">${actionHtml}</div>
            </article>
          `;
        }).join("")}
      </div>
    `;

    grid.querySelectorAll("[data-gacha-use]").forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.gachaUse;
        const kind = btn.dataset.gachaKind;
        if (kind === "mascot") {
          window.ReviewMascotController?.setMascot(id);
          await deps.savePrefs({ mascot_id: id });
          window.ReviewAudio?.playMascotSound?.(id, "poke");
          deps.toast("已切换陪学玩偶");
        } else {
          const curEquipped = kind === "accessory" ? wallet.equipped_accessory : wallet.equipped_voice;
          const nextId = curEquipped === id ? "" : id;
          const res = await deps.postJSON("/api/gacha/equip", { kind, item_id: nextId });
          if (!res || !res.ok) return deps.toast((res && res.error) || "操作失败");
          const curSt = deps.getState();
          if (curSt && curSt.prefs && res.gacha_wallet) {
            curSt.prefs.gacha_wallet = res.gacha_wallet;
          }
          window.ReviewAudio?.play("click");
          deps.toast(nextId ? "已给玩偶戴上挂饰！" : "已卸下挂饰");
        }
        deps.onWalletChanged();
        renderModal();
      };
    });

    grid.querySelectorAll("[data-gacha-inspect]").forEach((btn) => {
      btn.onclick = () => {
        const item = poolItems.find((x) => x.id === btn.dataset.gachaInspect);
        if (!item) return;
        window.ReviewAudio?.play("click");
        showInteractive3D(item, false);
      };
    });

    grid.querySelectorAll("[data-gacha-preview-voice]").forEach((btn) => {
      btn.onclick = () => {
        const item = poolItems.find((x) => x.id === btn.dataset.gachaPreviewVoice);
        if (!item) return;
        window.ReviewAudio?.playVoiceClipUrl?.(item.clipUrl, { line: item.quote || item.name });
      };
    });

    grid.querySelectorAll("[data-gacha-showcase]").forEach((btn) => {
      btn.onclick = () => {
        const mid = btn.dataset.gachaShowcase || "";
        setOpen(false);
        window.ReviewShowcase?.open(mid);
      };
    });
  }

  async function runDraw() {
    if (drawBusy) return;
    const reg = window.ReviewGachaRegistry;
    if (!reg) return;
    const wallet = currentWallet();
    if (Number(wallet.tickets || 0) < 1) {
      deps.toast("抽卡次数用完啦～刷题连对 2 题、通关章节或完成模拟教 AI 即可获得！");
      return;
    }

    drawBusy = true;
    latestResult = null;
    renderModal();

    const rollOut = reg.rollFromPool("all", wallet, currentBalance());
    const rolled = rollOut.item;
    const pityTriggered = rollOut.pityTriggered || "";
    const itemType = rolled.type || "mascot";
    const affTargetId = itemType === "mascot" ? rolled.id : (itemType === "voice" ? (rolled.targetMascot || "") : "");
    const affInfo = affTargetId && reg.getMascotAffinity ? reg.getMascotAffinity(affTargetId, wallet, false) : null;
    const res = await deps.postJSON("/api/gacha/commit", {
      pool: "all",
      item_id: rolled.id,
      item_type: itemType,
      item_name: rolled.name,
      rarity: rolled.rarity,
      target_mascot: rolled.targetMascot || "",
      affinity_max: affInfo ? affInfo.max : 0
    });

    if (!res || !res.ok) {
      drawBusy = false;
      deps.toast((res && res.error) || "开启盲盒失败");
      renderModal();
      return;
    }

    const st = deps.getState();
    if (st && st.prefs && res.gacha_wallet) {
      st.prefs.gacha_wallet = res.gacha_wallet;
    }

    const finishReveal = () => {
      drawBusy = false;
      latestResult = {
        item: rolled,
        duplicate: !!res.duplicate,
        shardsGained: res.shards_gained || 0,
        pityTriggered,
        affinityTarget: res.affinity_target || "",
        affinityGained: res.affinity_gained || 0,
        affinityCurrent: res.affinity_current || 0,
        affinityMax: res.affinity_max || (affInfo ? affInfo.max : 4)
      };
      if (itemType === "mascot") {
        window.ReviewAudio?.playMascotSound?.(rolled.id, "celebrate");
      } else if (itemType === "voice" && rolled.clipUrl) {
        window.ReviewAudio?.playVoiceClipUrl?.(rolled.clipUrl, { line: rolled.quote });
      } else {
        window.ReviewAudio?.play("gacha_gold");
      }
      deps.onWalletChanged();
      renderModal();
    };

    // 先播放立体盲盒摇晃开箱动画，再衔接 3D 倒角贴字箔卡出场！
    playBlindBoxUnbox(rolled, "all", finishReveal);
  }

  function setOpen(open) {
    const modal = document.getElementById("gachaBoxModal");
    if (!modal) return;
    if (!open) close3D();
    modal.classList.toggle("hidden", !open);
    if (open) renderModal();
  }

  function syncTopBadge(state) {
    const btn = document.getElementById("gachaBoxBtn");
    const badge = document.getElementById("gachaTicketBadge");
    if (!btn || !badge) return;
    const focusMinimal = !!(state && state.prefs && state.prefs.focus_minimal);
    btn.classList.toggle("hidden", focusMinimal);
    if (focusMinimal) setOpen(false);
    const tickets = Number((state && state.prefs && state.prefs.gacha_wallet && state.prefs.gacha_wallet.tickets) || 0);
    badge.textContent = String(tickets);
    badge.classList.toggle("has-tickets", tickets > 0);
  }

  function init(options) {
    deps = { ...deps, ...(options || {}) };

    const openBtn = document.getElementById("gachaBoxBtn");
    if (openBtn) {
      openBtn.onclick = () => {
        window.ReviewAudio?.play("click");
        setOpen(true);
      };
    }

    const closeBtn = document.getElementById("closeGachaBoxBtn");
    if (closeBtn) closeBtn.onclick = () => setOpen(false);

    document.querySelectorAll("#gachaPoolTabs [data-filter]").forEach((btn) => {
      btn.onclick = () => {
        activeFilter = btn.dataset.filter || "all";
        renderModal();
      };
    });

    const drawBtn = document.getElementById("gachaDrawOneBtn");
    if (drawBtn) drawBtn.onclick = runDraw;

    const exchBtn = document.getElementById("gachaExchangeBtn");
    if (exchBtn) {
      exchBtn.onclick = async () => {
        const res = await deps.postJSON("/api/gacha/exchange", {});
        if (!res || !res.ok) return deps.toast((res && res.error) || "碎片不足");
        const st = deps.getState();
        if (st && st.prefs && res.gacha_wallet) st.prefs.gacha_wallet = res.gacha_wallet;
        window.ReviewAudio?.play("correct");
        deps.toast("兑换成功！获得 +1 次盲盒机会");
        deps.onWalletChanged();
        renderModal();
      };
    }

    const freeToggle = document.getElementById("gachaFreePreviewToggle");
    if (freeToggle) {
      freeToggle.onchange = async (e) => {
        const val = !!e.target.checked;
        await deps.savePrefs({ free_preview_gacha: val });
        const settingsFree = document.getElementById("freePreviewToggle");
        if (settingsFree) settingsFree.checked = val;
        deps.onWalletChanged();
        renderModal();
        deps.toast(val ? "已开启自由预览：全部玩偶与挂饰可试用" : "已切回盲盒解锁模式");
      };
    }

    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("gachaBoxModal");
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden") && !drawBusy) {
        setOpen(false);
      }
    });
  }

  window.ReviewGachaBox = {
    init,
    open: () => setOpen(true),
    close: () => setOpen(false),
    render: renderModal,
    syncTopBadge
  };
})();
