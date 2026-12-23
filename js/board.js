// Chessboard: drag, or tap a piece and tap a square. In "free" mode any piece can go anywhere.
const FILES = "abcdefgh";
const NS = "http://www.w3.org/2000/svg";
const still = matchMedia("(prefers-reduced-motion: reduce)");
export const pieceSvg = (p) => `<svg class="piece" viewBox="0 0 40 40" aria-hidden="true"><use href="#${p}"></use></svg>`;

export class Board {
  /* opts: canGrab(sq), targets(sq) -> [{to, promotion}], free() -> bool,
     onMove(from, to, promo), onFree(from|null, to|null, piece), onTap(sq) -> true if it used the tap */
  constructor(el, opts) {
    Object.assign(this, { el, opts, orientation: "white", map: {}, selected: null, last: null, check: null, arrows: [], marks: {} });
    el.innerHTML = `<div class="squares">${'<div class="sq"></div>'.repeat(64)}</div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="promo" hidden></div>`;
    [this.squares, this.svg, this.promo] = el.children;
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("pointermove", (e) => this.move(e));
    addEventListener("pointerup", (e) => this.up(e));
    addEventListener("pointercancel", () => this.drop());
    this.render();
  }

  set(map, { last = null, check = null, arrows = [], marks = {}, slide = null } = {}) {
    Object.assign(this, { map: { ...map }, last, check, arrows, marks, selected: null });
    this.closePromo();
    this.render();
    if (slide && !this.dragged && !still.matches) this.slide(slide);
    this.dragged = false;
  }
  // [{ sq: [from, to], kind: "best" | "second" | "third" }], most important first
  setArrows(a) { this.arrows = a; this.drawArrows(); }
  orient(o) { this.orientation = o; this.selected = null; this.render(); }

  at(i) {
    const r = i >> 3, c = i & 7;
    return this.orientation === "white" ? FILES[c] + (8 - r) : FILES[7 - c] + (r + 1);
  }
  xy(sq) {
    const f = FILES.indexOf(sq[0]), r = +sq[1];
    return this.orientation === "white" ? [f, 8 - r] : [7 - f, r - 1];
  }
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
      if (this.selected === sq) cls.push("sel");
      if (this.check === sq) cls.push("check");
      if (go.has(sq)) cls.push(p ? "take" : "go");
      el.className = cls.join(" ");
      el.innerHTML = (p && this.drag?.from !== sq ? pieceSvg(p) : "")
        + (x === 0 ? `<i class="rank">${sq[1]}</i>` : "") + (y === 7 ? `<i class="file">${sq[0]}</i>` : "");
    });
    this.drawArrows();
  }

  drawArrows() {
    this.svg.innerHTML = "";
    const long = ({ sq: [a, b] }) => Math.hypot(...this.xy(a).map((v, i) => v - this.xy(b)[i]));
    // the best one goes on top, unless a shorter arrow would be hidden under it
    [...this.arrows].reverse().sort((a, b) => long(b) - long(a)).forEach(({ sq, kind }) => {
      const w = kind === "best" ? 1 : kind === "second" ? 0.86 : 0.7;
      const [a, b] = sq.map((s) => this.xy(s).map((v) => v + 0.5));
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
      const pt = (o, along, across) => `${(o[0] + ux * along - uy * across * w).toFixed(3)} ${(o[1] + uy * along + ux * across * w).toFixed(3)}`;
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", kind);
      p.setAttribute("d", `M${pt(a, 0.36, 0.09)}L${pt(b, -0.36, 0.09)}L${pt(b, -0.36, 0.26)}L${pt(b, 0.08, 0)}L${pt(b, -0.36, -0.26)}L${pt(b, -0.36, -0.09)}L${pt(a, 0.36, -0.09)}Z`);
      this.svg.append(p);
    });
  }

  slide([from, to]) {
    const [x1, y1] = this.xy(from), [x2, y2] = this.xy(to);
    const el = this.squares.children[y2 * 8 + x2].querySelector(".piece");
    el?.animate([{ transform: `translate(${(x1 - x2) * 100}%, ${(y1 - y2) * 100}%)`, zIndex: 5 }, { transform: "none", zIndex: 5 }], { duration: 190, easing: "ease-out" });
  }

  // a drag that starts on the piece row
  grabNew(piece, e) { this.start(null, piece, e); }

  start(from, piece, e) {
    this.drag = { from, piece, x: e.clientX, y: e.clientY, moved: false, again: this.selected === from };
    const g = document.createElement("div");
    g.className = "ghost";
    g.style.width = g.style.height = this.squares.clientWidth / 8 + "px";
    g.innerHTML = pieceSvg(piece);
    g.hidden = !from;
    document.body.append(g);
    this.ghost = g;
    this.place(e);
  }
  place(e) {
    const s = this.squares.clientWidth / 16;
    this.ghost.style.transform = `translate(${e.clientX - s}px, ${e.clientY - s}px)`;
  }
  drop() { this.drag = null; this.ghost?.remove(); this.ghost = null; this.render(); }

  down(e) {
    if (e.button || !this.promo.hidden) return;
    const sq = this.from(e);
    if (!sq) return;
    if (this.opts.onTap(sq)) { e.preventDefault(); return; }
    if (this.selected && this.selected !== sq) {
      const legal = this.opts.targets(this.selected).filter((m) => m.to === sq);
      if (legal.length) return this.finish(this.selected, sq, legal);
      if (this.opts.free() && !this.map[sq]) { const f = this.selected; this.selected = null; return this.opts.onFree(f, sq, this.map[f]); }
    }
    if (this.map[sq] && this.opts.canGrab(sq)) {
      e.preventDefault();
      this.start(sq, this.map[sq], e);
      this.selected = sq;
    } else this.selected = null;
    this.render();
  }
  move(e) {
    if (!this.drag) return;
    if (Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) > 5) { this.drag.moved = true; this.ghost.hidden = false; }
    this.place(e);
  }
  up(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null; this.ghost.remove(); this.ghost = null;
    const sq = this.from(e);
    if (!d.from) { if (d.moved && sq) this.opts.onFree(null, sq, d.piece); return; }
    if (sq === d.from) { if (d.again && !d.moved) this.selected = null; return this.render(); }
    if (sq) {
      const legal = this.opts.targets(d.from).filter((m) => m.to === sq);
      if (legal.length) { this.dragged = true; return this.finish(d.from, sq, legal); }
    }
    this.selected = null;
    if (this.opts.free()) return this.opts.onFree(d.from, sq, d.piece);
    this.render();
  }

  finish(from, to, legal) {
    this.selected = null;
    if (!legal.some((m) => m.promotion)) return this.opts.onMove(from, to);
    const [x, y] = this.xy(to), c = this.map[from][0];
    this.promo.innerHTML = ["q", "r", "b", "n"].map((p, i) =>
      `<button data-p="${p}" style="left:${x * 12.5}%;top:${(y ? y - i : i) * 12.5}%">${pieceSvg(c + p)}</button>`).join("");
    this.promo.hidden = false;
    this.render();
    this.promo.onclick = (ev) => {
      const p = ev.target.closest("button")?.dataset.p;
      this.closePromo();
      p ? this.opts.onMove(from, to, p) : this.render();
    };
  }
  closePromo() { this.promo.hidden = true; this.promo.innerHTML = ""; }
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
