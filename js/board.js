// Chessboard: drag, or tap a piece and tap a square. In "free" mode any piece can go anywhere.
import { NAMES } from "./words.js";
const FILES = "abcdefgh";
const NS = "http://www.w3.org/2000/svg";
const still = matchMedia("(prefers-reduced-motion: reduce)");
export const pieceSvg = (p) => `<svg class="piece" viewBox="0 0 40 40" aria-hidden="true"><use href="#${p}"></use></svg>`;

const LIFT = 1.18;        // how much bigger a piece gets in your hand
const TILT = 12;          // the most it leans while you move it, in degrees
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Board {
  /* opts: canGrab(sq), targets(sq) -> [{to, promotion}], free() -> bool,
     onMove(from, to, promo), onFree(from|null, to|null, piece), onTap(sq) -> true if it used the tap */
  constructor(el, opts) {
    Object.assign(this, { el, opts, orientation: "white", map: {}, selected: null, last: null, check: null, arrows: [], marks: {}, badge: null });
    this.drag = this.ghost = this.over = this.land = null;
    this.movingUntil = 0; // when the piece on its way to its square gets there
    el.innerHTML = `<div class="squares">${'<div class="sq"></div>'.repeat(64)}</div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="promo" hidden></div><div class="badges"></div><p class="sr" aria-live="polite"></p>`;
    [this.squares, this.svg, this.promo, this.badges, this.say] = el.children;
    this.cursor = "e2"; el.tabIndex = 0;
    el.addEventListener("keydown", (e) => this.key(e));
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("mousedown", (e) => e.preventDefault()); // a click doesn't take the arrow keys away from the page
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("pointermove", (e) => this.move(e));
    addEventListener("pointerup", (e) => this.up(e));
    addEventListener("pointercancel", (e) => { if (this.drag?.id === e.pointerId) this.drop(); });
    this.render();
  }

  // badge: { sq, html, cls } puts a small mark on that square's corner and colours the square
  set(map, { last = null, check = null, arrows = [], marks = {}, slide = null, badge = null } = {}) {
    const old = this.map, land = this.land;
    this.land = null;
    // a piece in your hand stays there, unless it isn't on the board any more
    if (this.drag?.from && map[this.drag.from] !== this.drag.piece) this.letGo();
    Object.assign(this, { map: { ...map }, last, check, arrows, marks, badge, selected: this.drag?.from || null });
    this.closePromo();
    this.render();
    if (!still.matches) this.animateMove(old, slide, land);
    this.drawBadge();
  }
  // [{ sq: [from, to], kind: "best" | "second" | "third" }], most important first
  setArrows(a) { this.arrows = a; this.drawArrows(); }
  orient(o) {
    this.orientation = o; this.selected = null; this.land = null;
    this.closePromo();
    this.squares.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    this.squares.querySelectorAll(".gone").forEach((g) => g.remove());
    this.movingUntil = 0;
    this.render();
    this.drawBadge();
  }

  at(i) {
    const r = i >> 3, c = i & 7;
    return this.orientation === "white" ? FILES[c] + (8 - r) : FILES[7 - c] + (r + 1);
  }
  xy(sq) { return spotOf(sq, this.orientation); }
  cell(sq) { const [x, y] = this.xy(sq); return this.squares.children[y * 8 + x]; }
  from(e) {
    const b = this.squares.getBoundingClientRect();
    const x = Math.floor(((e.clientX - b.left) / b.width) * 8), y = Math.floor(((e.clientY - b.top) / b.height) * 8);
    return x < 0 || x > 7 || y < 0 || y > 7 ? null : this.at(y * 8 + x);
  }

  render() {
    const t = this.selected ? this.opts.targets(this.selected) : [];
    const go = new Set(t.map((m) => m.to));
    [...this.squares.children].forEach((el, i) => {
      const sq = this.at(i), [x, y] = this.xy(sq), p = this.map[sq];
      const cls = ["sq", (x + y) % 2 ? "dark" : "light"];
      if (this.last?.includes(sq)) cls.push("last");
      if (this.marks[sq]) cls.push(this.marks[sq]);
      if (this.badge?.sq === sq) cls.push("r-" + this.badge.cls);
      if (this.selected === sq) cls.push("sel");
      if (this.check === sq) cls.push("check");
      if (go.has(sq)) cls.push(p ? "take" : "go");
      if (this.over === sq) cls.push("over");
      if (this.cursor === sq) cls.push("cur");
      if (p && this.drag?.from === sq) cls.push("held"); // a faint copy stays behind
      el.className = cls.join(" ");
      // squares that look the same are left alone, so a piece on the move keeps moving
      const key = `${p || ""} ${sq}`;
      if (el.shows === key) return;
      el.shows = key;
      el.innerHTML = (p ? pieceSvg(p) : "")
        + (x === 0 ? `<i class="rank">${sq[1]}</i>` : "") + (y === 7 ? `<i class="file">${sq[0]}</i>` : "");
    });
    this.drawArrows();
  }

  drawBadge() {
    const b = this.badge;
    if (!b) { this.badges.innerHTML = ""; return; }
    const [x, y] = this.xy(b.sq), size = 12.5 * 0.42;
    const left = Math.min(100 - size - 0.3, (x + 1) * 12.5 - size * 0.67), top = Math.max(0.3, y * 12.5 - size * 0.33);
    const wait = Math.max(0, this.movingUntil - performance.now());
    this.badges.innerHTML = `<span class="badge ${b.cls}" style="left:${left}%;top:${top}%;width:${size}%;height:${size}%;animation-delay:${Math.round(wait)}ms">${b.html}</span>`;
  }

  drawArrows() {
    this.svg.innerHTML = "";
    arrowShapes(this.arrows, this.orientation).forEach(({ kind, d }) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", kind);
      p.setAttribute("d", d);
      this.svg.append(p);
    });
  }

  /* ---- pieces on the move */
  // Shows how the board got from the old position to the new one.
  // slide: [from, to] of the move. land: where the piece was let go, if it was dragged.
  animateMove(old, slide, land) {
    let ms = 0;
    if (land) {
      // back where it came from, if the move didn't happen
      const back = this.map[land.from] === land.piece, to = back ? land.from : land.to;
      if (to && this.map[to]) ms = this.settle(to, land, back);
    }
    if (slide) {
      const [from, to] = slide, p = this.map[to];
      if (!p) return;
      if (!land) ms = this.slide(slide);
      const file = (s) => FILES.indexOf(s[0]);
      if (p[1] === "k" && from[1] === to[1] && Math.abs(file(from) - file(to)) === 2) { // the rook castles too
        const right = to[0] === "g", rook = (right ? "f" : "d") + to[1];
        if (this.map[rook] === p[0] + "r") this.slide([(right ? "h" : "a") + to[1], rook], 40);
      }
      if (old[from]?.[0] === p[0]) {
        const passing = old[from][1] === "p" && from[0] !== to[0] && !old[to] ? to[0] + from[1] : to;
        if (old[passing] && old[passing][0] !== p[0]) this.vanish(passing, old[passing], land ? 60 : ms * 0.6);
      }
    }
    if (ms) this.movingUntil = performance.now() + ms;
  }

  // Slide in from another square, lifting a little on the way. Gives back how long it takes.
  slide([from, to], delay = 0) {
    const el = this.cell(to).querySelector(".piece");
    if (!el || from === to) return 0;
    const [x1, y1] = this.xy(from), [x2, y2] = this.xy(to), far = Math.hypot(x1 - x2, y1 - y2);
    const duration = clamp(170 + far * 14, 180, 260);
    el.animate({ translate: [`${(x1 - x2) * 100}% ${(y1 - y2) * 100}%`, "0 0"], zIndex: [5, 5] }, { duration, delay, easing: "cubic-bezier(.35,.05,.2,1)", fill: "backwards" });
    el.animate({ scale: ["1", "1.13", "1"], transform: ["translateY(0)", "translateY(-7%)", "translateY(0)"] }, { duration, delay, easing: "ease-in-out" });
    return duration + delay;
  }

  // Put down a piece that was in your hand: a tiny drop when it lands, a glide when it goes back.
  settle(sq, { x, y, tilt = 0 }, back = false, hop = false) {
    const cell = this.cell(sq), el = cell.querySelector(".piece");
    if (!el || still.matches) return 0;
    const r = cell.getBoundingClientRect(), dx = x - r.left - r.width / 2, dy = y - r.top - r.height / 2;
    const far = Math.hypot(dx, dy) / r.width;
    const glide = hop ? 90 : back ? clamp(150 + far * 25, 160, 280) : 90, drop = hop ? 190 : 140, duration = glide + drop, at = glide / duration;
    el.animate({ translate: [`${dx}px ${dy}px`, "0 0"], rotate: [`${tilt}deg`, "0deg"], zIndex: [5, 5] }, { duration: glide, easing: "cubic-bezier(.3,.1,.25,1)" });
    el.animate(hop
      ? [{ scale: LIFT, transform: "none" }, { scale: 1.08, transform: "translateY(-10%)", offset: at }, { scale: "1.05 .94", transform: "none", offset: at + (1 - at) * 0.6 }, { scale: 1, transform: "none" }]
      : [{ scale: LIFT }, { scale: "1.07 .92", offset: at }, { scale: ".98 1.03", offset: at + (1 - at) * 0.55 }, { scale: 1 }], { duration, easing: "ease-out" });
    return duration;
  }

  // The piece that was taken shrinks away under the one that took it.
  vanish(sq, piece, delay) {
    const g = document.createElement("div");
    g.className = "gone";
    g.innerHTML = pieceSvg(piece);
    this.cell(sq).append(g);
    const rm = () => g.remove();
    g.animate({ opacity: [1, 0], scale: ["1", ".45"] }, { duration: 150, delay, easing: "ease-in", fill: "both" }).finished.then(rm, rm);
  }

  /* ---- the piece in your hand */
  // a drag that starts on the piece row
  grabNew(piece, e) { this.letGo(); this.start(null, piece, e); }

  start(from, piece, e) {
    const s = this.squares.clientWidth / 8, up = e.pointerType === "touch" ? s * 0.45 : 0; // so a finger doesn't cover it
    this.drag = { id: e.pointerId, from, piece, x: e.clientX, y: e.clientY, moved: false, again: this.selected === from };
    const g = document.createElement("div");
    g.className = "ghost";
    g.style.width = g.style.height = s + "px";
    g.innerHTML = `<i class="shade"></i><div class="lift">${pieceSvg(piece)}</div>`;
    g.hidden = !from;
    document.body.append(g);
    document.documentElement.classList.add("holding");
    this.ghost = g;
    // h: the hand. It starts where the piece stands and catches up with the pointer right away.
    const h = (this.hand = { s, up, x: e.clientX, y: e.clientY, ox: 0, oy: 0, v: 0, tilt: 0, lastX: e.clientX, t: performance.now() });
    if (from) {
      const r = this.cell(from).getBoundingClientRect();
      if (!still.matches) { h.ox = r.left + r.width / 2 - h.x; h.oy = r.top + r.height / 2 - (h.y - up); }
      this.rise();
    }
    this.hover(e);
    this.place();
    const tick = (now) => {
      if (this.ghost !== g) return;
      this.sway(now);
      this.place();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  rise() {
    const lift = this.ghost.querySelector(".lift");
    if (still.matches) { lift.style.scale = LIFT; return; }
    lift.animate({ scale: [1, 1.27, 1.14, LIFT], offset: [0, 0.4, 0.72, 1] }, { duration: 230, easing: "ease-out", fill: "forwards" });
  }
  // lean into the direction it's moving, and swing back upright when it stops
  sway(now) {
    const h = this.hand, dt = clamp(now - h.t, 1, 50);
    h.t = now;
    if (still.matches) return;
    const keep = Math.exp(-dt / 38);
    h.ox *= keep; h.oy *= keep;
    const v = ((h.x - h.lastX) / h.s) * (1000 / dt); // squares a second
    h.lastX = h.x;
    h.v += (v - h.v) * (1 - Math.exp(-dt / 45));
    h.tilt += (clamp(h.v * 1.5, -TILT, TILT) - h.tilt) * (1 - Math.exp(-dt / 70));
  }
  spot() { const h = this.hand; return { x: h.x + h.ox, y: h.y - h.up + h.oy, tilt: h.tilt }; } // the middle of the held piece
  place() {
    const { x, y, tilt } = this.spot(), s = this.hand.s / 2;
    this.ghost.style.transform = `translate(${x - s}px, ${y - s}px)`;
    this.ghost.lastChild.style.rotate = `${tilt.toFixed(2)}deg`;
  }
  hover(e) {
    const sq = e && !this.ghost.hidden ? this.from(e) : null;
    if (sq === this.over) return;
    if (this.over) this.cell(this.over).classList.remove("over");
    this.over = sq;
    if (sq) this.cell(sq).classList.add("over");
  }
  // empty the hand, without drawing the board again. Gives back where the piece was.
  letGo() {
    if (!this.drag) return null;
    const at = this.spot();
    if (this.over) this.cell(this.over).classList.remove("over");
    this.ghost.remove();
    document.documentElement.classList.remove("holding");
    this.drag = this.ghost = this.over = null;
    return at;
  }
  drop() { this.letGo(); this.render(); }

  down(e) {
    if (document.activeElement === this.el) this.el.blur(); // using the mouse now: the arrow keys go back to the page
    if (this.drag) { if (e.pointerId !== this.drag.id && !e.isPrimary) return; this.drop(); }
    if (e.button || !this.promo.hidden) return;
    const sq = this.from(e);
    if (!sq) return;
    if (this.tap(sq)) return;
    if (this.map[sq] && this.opts.canGrab(sq)) {
      e.preventDefault();
      this.start(sq, this.map[sq], e);
      this.selected = sq;
    } else this.selected = null;
    this.render();
  }
  // Use the tool in your hand, or send the chosen piece here. true if that did something.
  tap(sq) {
    if (this.opts.onTap(sq)) return true;
    if (!this.selected || this.selected === sq) return false;
    const from = this.selected, legal = this.opts.targets(from).filter((m) => m.to === sq);
    if (legal.length) { this.finish(from, sq, legal); return true; }
    if (!this.opts.free() || this.map[sq]) return false;
    this.selected = null;
    this.render(); // the move may be refused
    this.opts.onFree(from, sq, this.map[from]);
    return true;
  }
  // Without a mouse: the arrow keys move a cursor, Enter or Space is a tap, Escape lets go.
  key(e) {
    if (e.key === "Escape" && !this.promo.hidden) { const keys = this.promo.matches(":focus-within"); this.closePromo(); this.render(); if (keys) this.el.focus(); return; }
    if (e.altKey || e.ctrlKey || e.metaKey || e.target !== this.el || !this.el.matches(":focus-visible") || this.drag) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], sq = this.cursor;
    if (step) {
      const [x, y] = this.xy(sq).map((v, i) => clamp(v + step[i], 0, 7));
      this.cursor = this.at(y * 8 + x);
    } else if (e.key === "Enter" || e.key === " ") {
      if (!this.tap(sq)) this.selected = this.selected !== sq && this.map[sq] && this.opts.canGrab(sq) ? sq : null;
    } else if (e.key === "Escape") this.selected = null;
    else return;
    e.preventDefault(); e.stopPropagation(); // the arrows also step through a game
    this.render();
    const p = this.map[this.cursor];
    this.say.textContent = `${this.cursor}, ${p ? `${p[0] === "w" ? "white" : "black"} ${NAMES[p[1]]}` : "empty"}${this.selected === this.cursor ? ", picked up" : ""}`;
  }
  move(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (e.pointerType === "mouse" && !e.buttons) return this.drop(); // let go somewhere we couldn't see
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true;
    if (d.moved && this.ghost.hidden) { this.ghost.hidden = false; this.rise(); }
    this.hand.x = e.clientX; this.hand.y = e.clientY;
    this.hover(e);
    this.place();
  }
  up(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const at = this.letGo(), sq = this.from(e);
    if (!d.from) {
      if (d.moved && sq) this.putDown({ ...at, from: null, to: sq, piece: d.piece }, () => this.opts.onFree(null, sq, d.piece));
      return;
    }
    if (sq === d.from) {
      if (d.again && !d.moved) this.selected = null;
      this.render();
      this.settle(sq, at, false, !d.moved);
      return;
    }
    const land = { ...at, from: d.from, to: sq, piece: d.piece };
    if (sq) {
      const legal = this.opts.targets(d.from).filter((m) => m.to === sq);
      if (legal.length) return this.putDown(land, () => this.finish(d.from, sq, legal));
    }
    this.selected = null;
    if (this.opts.free()) return this.putDown(land, () => this.opts.onFree(d.from, sq, d.piece));
    this.render();
    this.settle(d.from, at, true);
  }
  // land is used by the set() that act() leads to. If there isn't one, the piece goes back.
  putDown(land, act) {
    this.land = land;
    act();
    if (this.land !== land) return;
    this.land = null;
    this.render();
    if (land.from && this.map[land.from] === land.piece) this.settle(land.from, land, true);
  }

  finish(from, to, legal) {
    this.selected = null;
    if (!legal.some((m) => m.promotion)) return this.opts.onMove(from, to);
    const [x, y] = this.xy(to), c = this.map[from][0];
    this.promo.innerHTML = ["q", "r", "b", "n"].map((p, i) =>
      `<button data-p="${p}" aria-label="${NAMES[p]}" style="left:${x * 12.5}%;top:${(y ? y - i : i) * 12.5}%">${pieceSvg(c + p)}</button>`).join("");
    this.promo.hidden = false;
    this.render();
    const keys = this.el.matches(":focus-visible");
    if (keys) this.promo.firstChild.focus();
    this.promo.onclick = (ev) => {
      const p = ev.target.closest("button")?.dataset.p;
      if (keys) this.el.focus();
      this.closePromo();
      p ? this.opts.onMove(from, to, p) : this.render();
    };
  }
  closePromo() { this.promo.hidden = true; this.promo.innerHTML = ""; }
}

// Column and row of a square, counted from the top left. up: whose side is at the bottom
function spotOf(sq, up) {
  const f = FILES.indexOf(sq[0]), r = +sq[1];
  return up === "white" ? [f, 8 - r] : [7 - f, r - 1];
}
// The arrows as outlines on an 8 by 8 board, for ours and for the one on chess.com's page.
export function arrowShapes(arrows, up) {
  const xy = (sq) => spotOf(sq, up), long = ({ sq: [a, b] }) => Math.hypot(...xy(a).map((v, i) => v - xy(b)[i]));
  // the best one goes on top, unless a shorter arrow would be hidden under it
  return [...arrows].reverse().sort((a, b) => long(b) - long(a)).map(({ sq, kind }) => {
    const w = kind === "best" ? 1 : kind === "second" ? 0.86 : 0.7;
    const [a, b] = sq.map((s) => xy(s).map((v) => v + 0.5));
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
    const pt = (o, along, across) => `${(o[0] + ux * along - uy * across * w).toFixed(3)} ${(o[1] + uy * along + ux * across * w).toFixed(3)}`;
    return { kind, d: `M${pt(a, 0.36, 0.09)}L${pt(b, -0.36, 0.09)}L${pt(b, -0.36, 0.26)}L${pt(b, 0.08, 0)}L${pt(b, -0.36, -0.26)}L${pt(b, -0.36, -0.09)}L${pt(a, 0.36, -0.09)}Z` };
  });
}

export function mapFromFen(fen) {
  const map = {};
  fen.split(" ")[0].split("/").forEach((row, r) => {
    let c = 0;
    for (const ch of row) {
      if (ch > "0" && ch < "9") c += +ch;
      else map[FILES[c++] + (8 - r)] = (ch < "a" ? "w" : "b") + ch.toLowerCase();
    }
  });
  return map;
}
export function fenFromMap(map) {
  const rows = [];
  for (let r = 8; r; r--) {
    let s = "";
    for (const f of FILES) { const p = map[f + r]; s += p ? (p[0] === "w" ? p[1].toUpperCase() : p[1]) : "1"; }
    rows.push(s.replace(/1+/g, (m) => m.length));
  }
  return rows.join("/");
}
