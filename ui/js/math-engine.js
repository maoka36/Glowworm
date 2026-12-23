/* -*- coding: utf-8 -*-
 * Offline-First LaTeX -> Native MathML & Markdown Inline Renderer
 * Works 100% offline in macOS WKWebView, Safari, and Windows Edge/Chrome (including file:// exports).
 * Automatically delegates to window.katex if locally present.
 */
(function () {
  "use strict";

  const SYMBOLS = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
    lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
    tau: "τ", upsilon: "υ", phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
    Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
    infty: "∞", partial: "∂", nabla: "∇", pm: "±", mp: "∓", times: "×", div: "÷",
    cdot: "⋅", cdots: "⋯", ldots: "…", dots: "…",
    leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈",
    sim: "∼", simeq: "≃", equiv: "≡", propto: "∝",
    to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐",
    Leftrightarrow: "⇔", iff: "⇔", mapsfrom: "↤", mapsto: "↦",
    in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
    cup: "∪", cap: "∩", emptyset: "∅", forall: "∀", exists: "∃",
    therefore: "∴", because: "∵", perp: "⊥", parallel: "∥", angle: "∠",
    int: "∫", iint: "∬", iiint: "∭", oint: "∮", sum: "∑", prod: "∏",
    ell: "ℓ", Re: "ℜ", Im: "ℑ", prime: "′"
  };

  const FUNCTIONS = new Set([
    "sin", "cos", "tan", "cot", "sec", "csc",
    "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
    "ln", "log", "exp", "lim", "sup", "inf", "max", "min", "det", "dim", "rank", "ker"
  ]);

  const UNDER_OVER_OPS = new Set(["∑", "∏", "lim"]);

  const BB_MAP = {
    R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", E: "𝔼", P: "ℙ"
  };

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function readGroup(src, pos) {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
    if (pos >= src.length) return { content: "", next: pos };
    if (src[pos] === "{") {
      let depth = 1;
      let i = pos + 1;
      while (i < src.length && depth > 0) {
        if (src[i] === "\\" && i + 1 < src.length) {
          i += 2;
          continue;
        }
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        i++;
      }
      return { content: src.slice(pos + 1, i - 1), next: i };
    }
    if (src[pos] === "\\") {
      let i = pos + 1;
      if (i < src.length && /[a-zA-Z]/.test(src[i])) {
        while (i < src.length && /[a-zA-Z]/.test(src[i])) i++;
      } else if (i < src.length) {
        i++;
      }
      return { content: src.slice(pos, i), next: i };
    }
    return { content: src[pos], next: pos + 1 };
  }

  function readBracketOpt(src, pos) {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
    if (src[pos] !== "[") return null;
    let depth = 1;
    let i = pos + 1;
    while (i < src.length && depth > 0) {
      if (src[i] === "[") depth++;
      else if (src[i] === "]") depth--;
      i++;
    }
    return { content: src.slice(pos + 1, i - 1), next: i };
  }

  function parseMatrix(envName, body) {
    const rows = body.trim().split(/\\\\/).filter(r => r.trim().length > 0);
    const trs = rows.map(r => {
      const cols = r.split("&").map(c => `<mtd>${texToMathMLInner(c.trim())}</mtd>`).join("");
      return `<mtr>${cols}</mtr>`;
    }).join("");
    let open = "", close = "";
    if (envName === "pmatrix") { open = "("; close = ")"; }
    else if (envName === "bmatrix") { open = "["; close = "]"; }
    else if (envName === "vmatrix") { open = "|"; close = "|"; }
    else if (envName === "cases") { open = "{"; close = ""; }
    return `<mrow>${open ? `<mo stretchy="true">${open}</mo>` : ""}<mtable columnalign="left">${trs}</mtable>${close ? `<mo stretchy="true">${close}</mo>` : ""}</mrow>`;
  }

  function parseAtom(src, pos) {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
    if (pos >= src.length) return null;

    const ch = src[pos];
    if (ch === "{") {
      const g = readGroup(src, pos);
      return { mml: `<mrow>${texToMathMLInner(g.content)}</mrow>`, rawOp: "", next: g.next };
    }

    if (ch === "\\") {
      let i = pos + 1;
      if (i >= src.length) return { mml: "", rawOp: "", next: i };
      if (!/[a-zA-Z]/.test(src[i])) {
        const escCh = src[i];
        if (escCh === "," || escCh === ";" || escCh === ":" || escCh === " ") {
          return { mml: `<mspace width="0.22em"/>`, rawOp: "", next: i + 1 };
        }
        if (escCh === "!") {
          return { mml: "", rawOp: "", next: i + 1 };
        }
        return { mml: `<mo>${esc(escCh)}</mo>`, rawOp: escCh, next: i + 1 };
      }
      while (i < src.length && /[a-zA-Z]/.test(src[i])) i++;
      const cmd = src.slice(pos + 1, i);

      if (cmd === "left" || cmd === "right") {
        while (i < src.length && /\s/.test(src[i])) i++;
        if (src[i] === ".") return { mml: "", rawOp: "", next: i + 1 };
        if (src[i] === "\\") {
          const g = readGroup(src, i);
          const sym = g.content === "\\{" ? "{" : g.content === "\\}" ? "}" : g.content.replace(/^\\/, "");
          return { mml: `<mo stretchy="true">${esc(SYMBOLS[sym] || sym)}</mo>`, rawOp: "", next: g.next };
        }
        const delim = src[i] || "";
        return { mml: `<mo stretchy="true">${esc(delim)}</mo>`, rawOp: "", next: i + 1 };
      }

      if (cmd === "begin") {
        const envG = readGroup(src, i);
        const envName = envG.content.trim();
        const endTag = `\\end{${envName}}`;
        const endIdx = src.indexOf(endTag, envG.next);
        if (endIdx !== -1) {
          const body = src.slice(envG.next, endIdx);
          return { mml: parseMatrix(envName, body), rawOp: "", next: endIdx + endTag.length };
        }
      }

      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") {
        const num = readGroup(src, i);
        const den = readGroup(src, num.next);
        return {
          mml: `<mfrac><mrow>${texToMathMLInner(num.content)}</mrow><mrow>${texToMathMLInner(den.content)}</mrow></mfrac>`,
          rawOp: "",
          next: den.next
        };
      }

      if (cmd === "sqrt") {
        const opt = readBracketOpt(src, i);
        if (opt) {
          const rad = readGroup(src, opt.next);
          return {
            mml: `<mroot><mrow>${texToMathMLInner(rad.content)}</mrow><mrow>${texToMathMLInner(opt.content)}</mrow></mroot>`,
            rawOp: "",
            next: rad.next
          };
        }
        const rad = readGroup(src, i);
        return { mml: `<msqrt><mrow>${texToMathMLInner(rad.content)}</mrow></msqrt>`, rawOp: "", next: rad.next };
      }

      if (cmd === "text" || cmd === "textrm" || cmd === "textbf" || cmd === "mathrm") {
        const g = readGroup(src, i);
        return { mml: `<mtext>${esc(g.content)}</mtext>`, rawOp: "", next: g.next };
      }

      if (cmd === "mathbf" || cmd === "boldsymbol") {
        const g = readGroup(src, i);
        return { mml: `<mstyle mathvariant="bold">${texToMathMLInner(g.content)}</mstyle>`, rawOp: "", next: g.next };
      }

      if (cmd === "mathbb") {
        const g = readGroup(src, i);
        const k = g.content.trim();
        return { mml: `<mi>${esc(BB_MAP[k] || k)}</mi>`, rawOp: "", next: g.next };
      }

      if (cmd === "hat" || cmd === "bar" || cmd === "vec" || cmd === "tilde" || cmd === "dot") {
        const accMap = { hat: "^", bar: "¯", vec: "→", tilde: "~", dot: "˙" };
        const g = readGroup(src, i);
        return {
          mml: `<mover><mrow>${texToMathMLInner(g.content)}</mrow><mo>${accMap[cmd]}</mo></mover>`,
          rawOp: "",
          next: g.next
        };
      }

      if (cmd === "quad" || cmd === "qquad") {
        return { mml: `<mspace width="${cmd === "qquad" ? "2em" : "1em"}"/>`, rawOp: "", next: i };
      }

      if (FUNCTIONS.has(cmd)) {
        return { mml: `<mi mathvariant="normal">${esc(cmd)}</mi>`, rawOp: cmd, next: i };
      }

      if (Object.prototype.hasOwnProperty.call(SYMBOLS, cmd)) {
        const sym = SYMBOLS[cmd];
        const isIdent = /^[α-ωΑ-Ωℓ∞]$/.test(sym);
        const tag = isIdent ? "mi" : "mo";
        return { mml: `<${tag}>${esc(sym)}</${tag}>`, rawOp: sym, next: i };
      }

      return { mml: `<mi>${esc(cmd)}</mi>`, rawOp: cmd, next: i };
    }

    if (/[0-9]/.test(ch)) {
      let i = pos;
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      return { mml: `<mn>${esc(src.slice(pos, i))}</mn>`, rawOp: "", next: i };
    }

    if (/[a-zA-Z]/.test(ch)) {
      return { mml: `<mi>${esc(ch)}</mi>`, rawOp: "", next: pos + 1 };
    }

    if (ch === "'") {
      return { mml: `<mo>′</mo>`, rawOp: "", next: pos + 1 };
    }

    // CJK characters inside math
    if (ch.charCodeAt(0) > 255) {
      let i = pos;
      while (i < src.length && src.charCodeAt(i) > 255) i++;
      return { mml: `<mtext>${esc(src.slice(pos, i))}</mtext>`, rawOp: "", next: i };
    }

    return { mml: `<mo>${esc(ch)}</mo>`, rawOp: ch, next: pos + 1 };
  }

  function texToMathMLInner(src) {
    let pos = 0;
    const out = [];
    while (pos < src.length) {
      while (pos < src.length && /\s/.test(src[pos])) pos++;
      if (pos >= src.length) break;
      if (src[pos] === "^" || src[pos] === "_") {
        // Orphan script
        const op = src[pos];
        const g = readGroup(src, pos + 1);
        const base = `<mrow/>`;
        out.push(op === "^" ? `<msup>${base}<mrow>${texToMathMLInner(g.content)}</mrow></msup>` : `<msub>${base}<mrow>${texToMathMLInner(g.content)}</mrow></msub>`);
        pos = g.next;
        continue;
      }

      const atom = parseAtom(src, pos);
      if (!atom) break;
      pos = atom.next;

      let sub = null;
      let sup = null;
      while (pos < src.length) {
        while (pos < src.length && /\s/.test(src[pos])) pos++;
        if (src[pos] === "_" && sub === null) {
          const g = readGroup(src, pos + 1);
          sub = `<mrow>${texToMathMLInner(g.content)}</mrow>`;
          pos = g.next;
        } else if (src[pos] === "^" && sup === null) {
          const g = readGroup(src, pos + 1);
          sup = `<mrow>${texToMathMLInner(g.content)}</mrow>`;
          pos = g.next;
        } else if (src[pos] === "'" && sup === null) {
          let pCount = 0;
          while (src[pos] === "'") { pCount++; pos++; }
          sup = `<mo>${"′".repeat(pCount)}</mo>`;
        } else {
          break;
        }
      }

      const useUnderOver = UNDER_OVER_OPS.has(atom.rawOp);
      if (sub && sup) {
        out.push(useUnderOver ? `<munderover>${atom.mml}${sub}${sup}</munderover>` : `<msubsup>${atom.mml}${sub}${sup}</msubsup>`);
      } else if (sub) {
        out.push(useUnderOver ? `<munder>${atom.mml}${sub}</munder>` : `<msub>${atom.mml}${sub}</msub>`);
      } else if (sup) {
        out.push(useUnderOver ? `<mover>${atom.mml}${sup}</mover>` : `<msup>${atom.mml}${sup}</msup>`);
      } else {
        out.push(atom.mml);
      }
    }
    return out.join("");
  }

  function renderTex(tex, displayMode) {
    const clean = String(tex || "").trim();
    if (!clean) return "";
    if (window.katex && typeof window.katex.renderToString === "function") {
      try {
        const html = window.katex.renderToString(clean, { displayMode: !!displayMode, throwOnError: false });
        return displayMode ? `<div class="math-display-wrap">${html}</div>` : `<span class="math-inline-wrap">${html}</span>`;
      } catch (_) {}
    }
    const inner = texToMathMLInner(clean);
    if (displayMode) {
      return `<div class="math-display-wrap"><math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${inner}</math></div>`;
    }
    return `<span class="math-inline-wrap"><math xmlns="http://www.w3.org/1998/Math/MathML" display="inline">${inner}</math></span>`;
  }

  function renderInlineText(text) {
    if (!text) return "";
    const tokens = [];
    const stash = (html) => {
      const key = `\u0000M${tokens.length}\u0000`;
      tokens.push(html);
      return key;
    };

    let s = String(text);
    // Display math $$...$$ or \[...\]
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => stash(renderTex(m, true)));
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => stash(renderTex(m, true)));
    // Inline math $...$ or \(...\)
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => stash(renderTex(m, false)));
    s = s.replace(/\$([^\$\n]+?)\$/g, (_, m) => stash(renderTex(m, false)));
    // Inline code `...`
    s = s.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code class="inline-code">${esc(code)}</code>`));

    // Escape remaining HTML safely
    s = esc(s);
    // Bold **...**
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Highlight ==...==
    s = s.replace(/==([^=]+)==/g, '<mark class="hl-mark">$1</mark>');
    // Red key mark !!...!!
    s = s.replace(/!!([^!]+)!!/g, '<span class="red-mark">$1</span>');
    // Glossary blue links [[term]]
    s = s.replace(/\[\[([^\]]+)\]\]/g, '<button type="button" class="term-link" data-term="$1">$1</button>');
    // Line breaks
    s = s.replace(/\n/g, "<br/>");

    // Restore stashed math & code
    s = s.replace(/\u0000M(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || "");
    return s;
  }

  window.ReviewMath = {
    renderTex,
    renderInlineText
  };
})();
