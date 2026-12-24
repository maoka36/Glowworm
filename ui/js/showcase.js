/* -*- coding: utf-8 -*-
 * ============================================================================
 * 萤窗 Glowworm · 独立角色展柜看台 & 游戏风选人界面（纯净音效版）
 * ----------------------------------------------------------------------------
 * - 独立侧边浮窗入口，不干扰主刷题区；开启「简洁专注模式」时自动隐藏
 * - 首次进入展柜赠送 1 次「免费任选解锁任意角色」机会，其余新角色需抽卡解锁
 * - 左侧：游戏选人式纵向角色层叠列（头像 + 精致衬线字体 + 稀有度光条 + 好感心数 + 未解锁打锁）
 * - 右侧：角色模型展台（实时叠戴配饰 + 4 姿态切换 + 好感度上限条）
 *         + 15 款服饰挂饰展架（已解锁可自由佩戴/卸下，未解锁打锁不可点）
 * ============================================================================
 */
(function () {
  "use strict";

  const TIER_ORDER = { HIDDEN: 0, SSR: 1, SR: 2, S: 3, R: 4 };
  let selectedId = "mochi-cat";
  let previewMood = "perch";
  let deps = {
    getState: () => null,
    postJSON: async () => ({ ok: false }),
    savePrefs: async () => ({ ok: false }),
    toast: () => {},
    onWalletChanged: () => {}
  };

  function currentWallet() {
    const st = deps.getState();
    return (st && st.prefs && st.prefs.gacha_wallet) || {
      unlocked_mascots: ["mochi-cat"],
      unlocked_accessories: [],
      equipped_accessory: "",
      free_mascot_picks: 1,
      affinity: {}
    };
  }

  function isFreePreview() {
    const st = deps.getState();
    return !!(st && st.prefs && st.prefs.free_preview_gacha);
  }

  function activeMascotId() {
    const st = deps.getState();
    return (st && st.prefs && st.prefs.mascot_id) || "mochi-cat";
  }

  function rarityLabel(r) {
    const map = (window.ReviewGachaRegistry && window.ReviewGachaRegistry.RARITY_LABELS) || {};
    return map[r] || r || "R";
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMascotVisual(id, mood, large) {
    const m = window.ReviewMascots && window.ReviewMascots.MASCOTS[id];
    if (m && typeof m.render === "function") {
      return m.render(mood || "perch");
    }
    return `<span class="${large ? "sc-fallback-lg" : "sc-fallback-sm"}">🐾</span>`;
  }

  const preloadedPoseUrls = new Set();
  function preloadFourPoses(id) {
    const reg = window.ReviewGachaRegistry;
    const meta = reg && reg.findMascotMeta ? reg.findMascotMeta(id) : null;
    const imgs = meta && meta.images;
    if (!imgs || typeof imgs !== "object") return;
    ["perch", "happy", "comfort", "dizzy"].forEach((k) => {
      const url = imgs[k];
      if (url && !preloadedPoseUrls.has(url)) {
        preloadedPoseUrls.add(url);
        const im = new Image();
        im.src = url;
      }
    });
  }

  function renderEquippedOverlay(wallet) {
    const accId = wallet && wallet.equipped_accessory;
    const reg = window.ReviewGachaRegistry;
    if (!accId || !reg) return "";
    const acc = reg.findAccessory(accId);
    if (!acc) return "";
    if (acc.overlayUrl) return `<span class="sc-pedestal-acc"><img src="${acc.overlayUrl}" alt="${escapeHtml(acc.name)}" /></span>`;
    if (acc.overlaySvg) return `<span class="sc-pedestal-acc">${acc.overlaySvg}</span>`;
    return "";
  }

  function sortedRoster(reg, wallet, freePrev) {
    const active = activeMascotId();
    return reg.MASCOT_POOL.slice().sort((a, b) => {
      const aAct = a.id === active ? 0 : 1;
      const bAct = b.id === active ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      const aUn = reg.isItemUnlocked(a, wallet, freePrev) ? 0 : 1;
      const bUn = reg.isItemUnlocked(b, wallet, freePrev) ? 0 : 1;
      if (aUn !== bUn) return aUn - bUn;
      const ta = TIER_ORDER[a.rarity] ?? 9;
      const tb = TIER_ORDER[b.rarity] ?? 9;
      if (ta !== tb) return ta - tb;
      return 0;
    });
  }

  function render() {
    const modal = document.getElementById("characterShowcaseModal");
    if (!modal || modal.classList.contains("hidden")) return;
    const reg = window.ReviewGachaRegistry;
    if (!reg) return;

    const wallet = currentWallet();
    const freePrev = isFreePreview();
    const activeId = activeMascotId();
    const freePicks = Number(wallet.free_mascot_picks || 0);
    const hasFreePick = freePicks > 0;
    const roster = sortedRoster(reg, wallet, freePrev);

    if (!roster.some((x) => x.id === selectedId)) {
      selectedId = roster[0] ? roster[0].id : "mochi-cat";
    }
    const sel = reg.findMascotMeta(selectedId) || roster[0];
    if (!sel) return;

    const selUnlocked = reg.isItemUnlocked(sel, wallet, freePrev);
    const selReallyOwned = reg.isItemUnlocked(sel, wallet, false);
    const selCanFreeClaim = hasFreePick && !selReallyOwned;
    const selDimLocked = !selUnlocked && !selCanFreeClaim;
    preloadFourPoses(sel.id);
    const aff = reg.getMascotAffinity(sel.id, wallet);
    const unlockedMascotsCount = reg.MASCOT_POOL.filter((m) => reg.isItemUnlocked(m, wallet, false)).length;

    const countEl = document.getElementById("showcaseRosterCount");
    if (countEl) countEl.textContent = `${unlockedMascotsCount} / ${reg.MASCOT_POOL.length}`;

    // 1. 左侧：游戏风纵向选人列（未解锁角色保留真实立绘与名字，单纯上锁变暗展示）
    const rosterEl = document.getElementById("showcaseRosterList");
    if (rosterEl) {
      rosterEl.innerHTML = roster.map((m) => {
        const un = reg.isItemUnlocked(m, wallet, freePrev);
        const reallyOwn = reg.isItemUnlocked(m, wallet, false);
        const canPickThis = hasFreePick && !reallyOwn;
        const mAff = reg.getMascotAffinity(m.id, wallet);
        const isSel = m.id === sel.id;
        const isAct = m.id === activeId;
        const avatarHtml = `<div class="sc-avatar-art">${renderMascotVisual(m.id, "perch", false)}</div>`;
        return `
          <button
            type="button"
            class="sc-roster-slot is-tier-${m.rarity} ${isSel ? "is-selected" : ""} ${isAct ? "is-active-buddy" : ""} ${un ? "" : (canPickThis ? "is-free-pickable" : "is-locked is-dim-locked")}"
            data-sc-select="${m.id}"
          >
            <span class="sc-slot-bar" aria-hidden="true"></span>
            <span class="sc-slot-avatar">${avatarHtml}</span>
            <span class="sc-slot-info">
              <span class="sc-slot-name">${escapeHtml(m.name)}</span>
              <span class="sc-slot-sub">
                <span class="sc-mini-tier is-${m.rarity}">${rarityLabel(m.rarity)}</span>
                <span class="sc-mini-heart">♥ ${mAff.current}/${mAff.max}</span>
              </span>
            </span>
            ${isAct ? `<span class="sc-slot-live" title="当前陪伴中">在岗</span>` : (canPickThis ? `<span class="sc-slot-gift" title="可免费解锁">🎁</span>` : (!un ? `<span class="sc-slot-padlock" aria-hidden="true">🔒</span>` : ""))}
          </button>
        `;
      }).join("");

      rosterEl.querySelectorAll("[data-sc-select]").forEach((btn) => {
        btn.onclick = () => {
          const nextId = btn.dataset.scSelect;
          if (nextId && nextId !== selectedId) {
            selectedId = nextId;
            previewMood = "perch";
            window.ReviewAudio?.play("click");
            render();
          }
        };
      });
    }

    // 2. 右侧：角色模型展台 + 15 款服饰挂饰展架（纯净音效版，无语音模块）
    const stageEl = document.getElementById("showcaseBoothStage");
    if (!stageEl) return;

    const heartsHtml = Array.from({ length: aff.max }, (_, idx) =>
      `<span class="sc-heart-pip ${idx < aff.current ? "is-filled" : ""}">${idx < aff.current ? "♥" : "♡"}</span>`
    ).join("");

    const accessories = reg.VOICE_ACCESSORY_POOL.filter((x) => x.type === "accessory");
    const ownedAccCount = accessories.filter((x) => reg.isItemUnlocked(x, wallet, false)).length;

    const freePickBannerHtml = hasFreePick
      ? `<div class="sc-free-pick-banner">
           <span>🎁 <strong>首次进馆福利</strong>：赠送 <strong>${freePicks}</strong> 次免费解锁任意角色机会！点击左侧带 🎁 的角色即可预览并直接免费带走，其余角色需在盲盒抽取解锁。</span>
         </div>`
      : "";

    stageEl.innerHTML = `
      ${freePickBannerHtml}
      <!-- 1. 模型展台区 -->
      <section class="sc-pedestal-card is-tier-${sel.rarity}">
        <div class="sc-pedestal-visual">
          <div class="sc-spotlight-ring" aria-hidden="true"></div>
          <div class="sc-pedestal-base" aria-hidden="true"></div>
          <button
            type="button"
            class="sc-model-figure ${selDimLocked ? "is-dim-locked" : ""}"
            id="scModelFigureBtn"
            title="点击试听该角色专属柔和微音效"
          >
            <span class="sc-pedestal-sprite" id="scPedestalSprite">${renderMascotVisual(sel.id, previewMood, true)}</span>${renderEquippedOverlay(wallet)}
            ${selDimLocked ? `<span class="sc-figure-lock-badge" aria-hidden="true">🔒</span>` : ""}
          </button>
          <div class="sc-pose-bar">
            ${[
              ["perch", "待机"],
              ["happy", "开心"],
              ["comfort", "安慰"],
              ["dizzy", "晕眩"]
            ].map(([mKey, mLabel]) => `
              <button type="button" class="sc-pose-btn ${previewMood === mKey ? "active" : ""}" data-sc-pose="${mKey}">${mLabel}</button>
            `).join("")}
          </div>
        </div>

        <div class="sc-pedestal-meta">
          <div class="sc-title-row">
            <h3 class="sc-char-title">${escapeHtml(sel.name)}</h3>
            <span class="rarity-badge rarity-${sel.rarity}">${rarityLabel(sel.rarity)}</span>
            ${selDimLocked ? `<span class="sc-locked-tag">🔒 未解锁</span>` : ""}
            ${!selReallyOwned && freePrev ? `<span class="sc-trial-tag">自由预览</span>` : ""}
          </div>
          <p class="sc-char-desc">${escapeHtml(sel.tagline || "")}</p>

          <!-- 好感度上限进度区 -->
          <div class="sc-affinity-box ${aff.isMax ? "is-max" : ""}">
            <div class="sc-affinity-head">
              <span class="sc-affinity-label">角色好感度</span>
              <span class="sc-affinity-title">${aff.title}</span>
              <span class="sc-affinity-num">${aff.current} / ${aff.max}</span>
            </div>
            <div class="sc-affinity-hearts">${heartsHtml}</div>
            <div class="sc-affinity-track"><div class="sc-affinity-fill" style="width:${aff.pct}%"></div></div>
            <div class="sc-affinity-note">解锁与盲盒重逢该角色可提升好感度（满级上限 ${aff.max}）</div>
          </div>

          <div class="sc-hero-actions">
            ${selCanFreeClaim
              ? `
                <button type="button" class="btn-primary sc-free-claim-btn" id="scFreeClaimBtn">🎁 免费解锁此角色（剩余 ${freePicks} 次）</button>
                <button type="button" class="btn-ghost sc-test-voice-btn" id="scTestSfxBtn">♪ 试听音效</button>
              `
              : selUnlocked
                ? `
                  <button type="button" class="btn-primary sc-deploy-btn" id="scDeployBtn" ${activeId === sel.id ? "disabled" : ""}>
                    ${activeId === sel.id ? "✓ 当前陪伴中" : "✦ 换上陪伴"}
                  </button>
                  <button type="button" class="btn-ghost sc-test-voice-btn" id="scTestSfxBtn">♪ 听音效</button>
                `
                : `
                  <button type="button" class="btn-ghost sc-deploy-btn" disabled>🔒 盲盒解锁后可登场</button>
                  <button type="button" class="btn-primary sc-goto-gacha-btn" id="scGotoGachaBtn">✦ 去开盲盒</button>
                `
            }
          </div>
        </div>
      </section>

      <!-- 2. 服饰挂饰展架（15 款，已解锁自由佩戴/卸下，未解锁打锁不可点） -->
      <section class="sc-shelf-card">
        <div class="sc-shelf-head">
          <div>
            <h4>🎀 服饰挂饰展架</h4>
            <span class="sc-shelf-sub">已解锁 ${ownedAccCount} / ${accessories.length} · 点击已解锁挂饰可自由佩戴或卸下，实时同步到伴学玩偶</span>
          </div>
          ${wallet.equipped_accessory
            ? `<button type="button" class="choice-chip" id="scUnequipAccBtn">卸下当前挂饰</button>`
            : ""
          }
        </div>
        <div class="sc-acc-grid">
          ${accessories.map((acc) => {
            const accUn = reg.isItemUnlocked(acc, wallet, freePrev);
            const accEq = wallet.equipped_accessory === acc.id;
            const iconHtml = acc.overlayUrl
              ? `<img src="${acc.overlayUrl}" alt="${escapeHtml(acc.name)}" />`
              : (acc.overlaySvg || "🎀");
            return `
              <button
                type="button"
                class="sc-acc-tile ${accEq ? "is-equipped" : ""} ${accUn ? "" : "is-locked"}"
                data-sc-acc="${acc.id}"
                ${accUn ? "" : "disabled"}
                title="${accUn ? `${acc.name}（点击${accEq ? "卸下" : "佩戴"}）` : `🔒 未解锁：${acc.name}（盲盒抽取解锁）`}"
              >
                <span class="sc-acc-icon">${iconHtml}</span>
                <span class="sc-acc-name">${escapeHtml(acc.name)}</span>
                ${!accUn ? `<span class="sc-tile-lock" aria-hidden="true">🔒</span>` : (accEq ? `<span class="sc-tile-eq">已戴</span>` : "")}
              </button>
            `;
          }).join("")}
        </div>
      </section>
    `;

    // 绑定事件：4 种姿态直接原地无闪烁切换，且同步播放对应人设微音效
    stageEl.querySelectorAll("[data-sc-pose]").forEach((btn) => {
      btn.onclick = () => {
        const nextPose = btn.dataset.scPose || "perch";
        previewMood = nextPose;
        stageEl.querySelectorAll("[data-sc-pose]").forEach((b) => b.classList.toggle("active", b === btn));
        const spriteEl = document.getElementById("scPedestalSprite");
        if (spriteEl) {
          spriteEl.innerHTML = renderMascotVisual(sel.id, previewMood, true);
        }
        const ev = nextPose === "happy" ? "correct" : nextPose === "comfort" ? "wrong" : nextPose === "dizzy" ? "shake" : "poke";
        window.ReviewAudio?.playMascotSound?.(sel.id, ev);
      };
    });

    const playModelSfx = () => {
      const ev = previewMood === "happy" ? "correct" : previewMood === "comfort" ? "wrong" : previewMood === "dizzy" ? "shake" : "poke";
      window.ReviewAudio?.playMascotSound?.(sel.id, ev);
    };

    const figBtn = document.getElementById("scModelFigureBtn");
    if (figBtn) figBtn.onclick = playModelSfx;
    const testBtn = document.getElementById("scTestSfxBtn");
    if (testBtn) testBtn.onclick = playModelSfx;

    const freeClaimBtn = document.getElementById("scFreeClaimBtn");
    if (freeClaimBtn) {
      freeClaimBtn.onclick = async () => {
        const res = await deps.postJSON("/api/gacha/claim-free-mascot", { mascot_id: sel.id });
        if (!res || !res.ok) return deps.toast((res && res.error) || "领取失败");
        const st = deps.getState();
        if (st && st.prefs) {
          if (res.gacha_wallet) st.prefs.gacha_wallet = res.gacha_wallet;
          st.prefs.mascot_id = sel.id;
        }
        window.ReviewMascotController?.setMascot(sel.id);
        window.ReviewAudio?.play("gacha_gold");
        deps.toast(`🎉 已免费解锁「${sel.name}」并换上陪伴！其余角色可在盲盒中抽取～`, 3800);
        deps.onWalletChanged();
        render();
      };
    }

    const deployBtn = document.getElementById("scDeployBtn");
    if (deployBtn) {
      deployBtn.onclick = async () => {
        if (!selUnlocked) return;
        window.ReviewMascotController?.setMascot(sel.id);
        await deps.savePrefs({ mascot_id: sel.id });
        window.ReviewAudio?.playMascotSound?.(sel.id, "poke");
        deps.toast(`已切换陪学伙伴：${sel.name}`);
        deps.onWalletChanged();
        render();
      };
    }

    const gotoGachaBtn = document.getElementById("scGotoGachaBtn");
    if (gotoGachaBtn) {
      gotoGachaBtn.onclick = () => {
        setOpen(false);
        window.ReviewGachaBox?.open();
      };
    }

    const unequipAccBtn = document.getElementById("scUnequipAccBtn");
    if (unequipAccBtn) {
      unequipAccBtn.onclick = async () => {
        const res = await deps.postJSON("/api/gacha/equip", { kind: "accessory", item_id: "" });
        if (!res || !res.ok) return deps.toast((res && res.error) || "操作失败");
        const st = deps.getState();
        if (st && st.prefs && res.gacha_wallet) st.prefs.gacha_wallet = res.gacha_wallet;
        window.ReviewAudio?.play("click");
        deps.toast("已卸下挂饰");
        deps.onWalletChanged();
        render();
      };
    }

    stageEl.querySelectorAll("[data-sc-acc]").forEach((btn) => {
      btn.onclick = async () => {
        if (btn.disabled) return;
        const accId = btn.dataset.scAcc;
        const nextId = wallet.equipped_accessory === accId ? "" : accId;
        const res = await deps.postJSON("/api/gacha/equip", { kind: "accessory", item_id: nextId });
        if (!res || !res.ok) return deps.toast((res && res.error) || "操作失败");
        const st = deps.getState();
        if (st && st.prefs && res.gacha_wallet) st.prefs.gacha_wallet = res.gacha_wallet;
        window.ReviewAudio?.play("click");
        deps.toast(nextId ? "已佩戴挂饰，实时同步到展台与玩偶！" : "已卸下挂饰");
        deps.onWalletChanged();
        render();
      };
    });
  }

  function setOpen(open, targetMascotId) {
    const modal = document.getElementById("characterShowcaseModal");
    if (!modal) return;
    if (open) {
      selectedId = targetMascotId || activeMascotId() || "mochi-cat";
      previewMood = "perch";
    }
    modal.classList.toggle("hidden", !open);
    if (open) render();
  }

  function syncVisibility(state) {
    const focusMinimal = !!(state && state.prefs && state.prefs.focus_minimal);
    const freePicks = Number((state && state.prefs && state.prefs.gacha_wallet && state.prefs.gacha_wallet.free_mascot_picks) || 0);
    const sideTab = document.getElementById("showcaseSideTab");
    const topBtn = document.getElementById("showcaseTopBtn");
    if (sideTab) {
      sideTab.classList.toggle("hidden", focusMinimal);
      sideTab.classList.toggle("has-free-gift", freePicks > 0);
    }
    if (topBtn) {
      topBtn.classList.toggle("hidden", focusMinimal);
      topBtn.classList.toggle("has-free-gift", freePicks > 0);
    }
    if (focusMinimal) setOpen(false);
    else render();
  }

  function init(options) {
    deps = { ...deps, ...(options || {}) };

    const openHandler = () => {
      window.ReviewAudio?.play("click");
      setOpen(true);
    };
    const sideTab = document.getElementById("showcaseSideTab");
    if (sideTab) sideTab.onclick = openHandler;
    const topBtn = document.getElementById("showcaseTopBtn");
    if (topBtn) topBtn.onclick = openHandler;

    const closeBtn = document.getElementById("closeShowcaseBtn");
    if (closeBtn) closeBtn.onclick = () => setOpen(false);

    const modal = document.getElementById("characterShowcaseModal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) setOpen(false);
      });
    }

    document.addEventListener("keydown", (e) => {
      const m = document.getElementById("characterShowcaseModal");
      if (e.key === "Escape" && m && !m.classList.contains("hidden")) {
        setOpen(false);
      }
    });
  }

  window.ReviewShowcase = {
    init,
    open: (id) => setOpen(true, id),
    close: () => setOpen(false),
    render,
    syncVisibility
  };
})();
