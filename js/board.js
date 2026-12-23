// Minimal interactive chessboard: click or drag to move, legal-move dots,
// last-move / check highlights, arrows, and a promotion picker.

const FILES = "abcdefgh";
const SVGNS = "http://www.w3.org/2000/svg";

export class Board {
  /**
   * opts.legalMoves(square) -> [{to, promotion}]  (empty if not movable)
   * opts.onMove(from, to, promotion)               (called with a legal move)
   */
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.orientation = "white";
    this.position = {};
    this.selected = null;
    this.lastMove = null;
    this.check = null;
    this.arrows = [];
    this.interactive = true;
    this.editor = null; // {getTool(): "move"|"erase"|"wq"…, onChange(position)}
    this._build();
  }

  _build() {
    this.el.classList.add("board");
    this.el.innerHTML = "";
    this.squaresEl = document.createElement("div");
    this.squaresEl.className = "squares";
    this.squares = {};
    for (let i = 0; i < 64; i++) {
      const sq = document.createElement("div");
      sq.className = "sq";
      this.squaresEl.appendChild(sq);
    }
    this.el.appendChild(this.squaresEl);

    this.arrowSvg = document.createElementNS(SVGNS, "svg");
    this.arrowSvg.setAttribute("viewBox", "0 0 8 8");
    this.arrowSvg.classList.add("arrows");
    this.el.appendChild(this.arrowSvg);

    this.promoEl = document.createElement("div");
    this.promoEl.className = "promo hidden";
    this.el.appendChild(this.promoEl);

    this.el.addEventListener("pointerdown", (e) => this._down(e));
    window.addEventListener("pointermove", (e) => this._move(e));
    window.addEventListener("pointerup", (e) => this._up(e));
    this.el.addEventListener("contextmenu", (e) => e.preventDefault());
    this._render();
  }

  setPosition(fen, { lastMove = null, check = null } = {}) {
    this.position = parseFenBoard(fen);
    this.lastMove = lastMove;
    this.check = check;
    this.selected = null;
    this._hidePromo();
    this._render();
  }

  setOrientation(color) {
    this.orientation = color;
    this._render();
  }

  flip() {
    this.setOrientation(this.orientation === "white" ? "black" : "white");
  }

  setArrows(arrows) {
    this.arrows = arrows || [];
    this._renderArrows();
  }

  // Free-placement mode for setting up positions. Pass null to leave it.
  setEditor(editor) {
    this.editor = editor;
    this.selected = null;
    this.el.classList.toggle("editing", !!editor);
    this._render();
  }

  setPiecesMap(position) {
    this.position = { ...position };
    this.lastMove = null;
    this.check = null;
    this.selected = null;
    this._render();
  }

  getPiecesMap() {
    return { ...this.position };
  }

  // Start dragging a piece that comes from outside the board (the editor palette).
  startExternalDrag(piece, e) {
    if (!this.editor) return;
    this.dragging = { from: null, piece, moved: true, startX: e.clientX, startY: e.clientY };
    this._makeGhost(e);
    e.preventDefault();
  }

  setInteractive(v) {
    this.interactive = v;
    if (!v) { this.selected = null; this._render(); }
  }

  // --- geometry ---
  _squareAt(index) {
    const r = Math.floor(index / 8), c = index % 8;
    return this.orientation === "white" ? FILES[c] + (8 - r) : FILES[7 - c] + (r + 1);
  }
  _xy(square) {
    const f = FILES.indexOf(square[0]), rk = +square[1];
    return this.orientation === "white" ? [f, 8 - rk] : [7 - f, rk - 1];
  }
  _squareFromEvent(e) {
    const rect = this.squaresEl.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this._squareAt(y * 8 + x);
  }

  // --- rendering ---
  _render() {
    const targets = this.selected ? this.opts.legalMoves(this.selected) : [];
    const targetSet = new Set(targets.map((m) => m.to));
    const kids = this.squaresEl.children;
    for (let i = 0; i < 64; i++) {
      const el = kids[i];
      const sq = this._squareAt(i);
      const [x, y] = this._xy(sq);
      const light = (x + y) % 2 === 0;
      const cls = ["sq", light ? "light" : "dark"];
      if (this.lastMove && (this.lastMove[0] === sq || this.lastMove[1] === sq)) cls.push("last");
      if (this.selected === sq) cls.push("selected");
      if (this.check === sq) cls.push("check");
      if (targetSet.has(sq)) cls.push(this.position[sq] ? "capture" : "target");
      el.className = cls.join(" ");
      el.dataset.square = sq;
      let html = "";
      const p = this.position[sq];
      if (p && !(this.dragging && this.dragging.from === sq)) html += pieceSvg(p);
      // coordinates
      const r = Math.floor(i / 8), c = i % 8;
      if (c === 0) html += `<span class="coord rank">${sq[1]}</span>`;
      if (r === 7) html += `<span class="coord file">${sq[0]}</span>`;
      el.innerHTML = html;
    }
    this._renderArrows();
  }

  _renderArrows() {
    const svg = this.arrowSvg;
    svg.innerHTML = "";
    const defs = document.createElementNS(SVGNS, "defs");
    svg.appendChild(defs);
    this.arrows.forEach((a, i) => {
      const id = "ah" + i;
      const marker = document.createElementNS(SVGNS, "marker");
      marker.setAttribute("id", id);
      marker.setAttribute("markerWidth", "4");
      marker.setAttribute("markerHeight", "4");
      marker.setAttribute("refX", "2.05");
      marker.setAttribute("refY", "2");
      marker.setAttribute("orient", "auto");
      const path = document.createElementNS(SVGNS, "path");
      path.setAttribute("d", "M0,0 L4,2 L0,4 z");
      path.setAttribute("fill", a.color || "#15781B");
      marker.appendChild(path);
      defs.appendChild(marker);

      const [x1, y1] = this._xy(a.from).map((v) => v + 0.5);
      const [x2, y2] = this._xy(a.to).map((v) => v + 0.5);
      const w = a.width || 0.16;
      const len = Math.hypot(x2 - x1, y2 - y1);
      const shorten = 0.3 + w * 2; // leave room for the head
      const ex = x2 - ((x2 - x1) / len) * shorten;
      const ey = y2 - ((y2 - y1) / len) * shorten;
      const line = document.createElementNS(SVGNS, "line");
      line.setAttribute("x1", x1); line.setAttribute("y1", y1);
      line.setAttribute("x2", ex); line.setAttribute("y2", ey);
      line.setAttribute("stroke", a.color || "#15781B");
      line.setAttribute("stroke-width", w);
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("marker-end", `url(#${id})`);
      line.setAttribute("opacity", a.opacity ?? 0.8);
      svg.appendChild(line);
    });
  }

  // --- interaction ---
  _down(e) {
    if (this.editor) { this._editDown(e); return; }
    if (e.button !== 0 || !this.interactive || this.promoPending) return;
    const sq = this._squareFromEvent(e);
    if (!sq) return;
    // Click on a highlighted target completes the move.
    if (this.selected && this.selected !== sq) {
      const moves = this.opts.legalMoves(this.selected).filter((m) => m.to === sq);
      if (moves.length) { this._tryMove(this.selected, sq, moves); return; }
    }
    if (this.position[sq] && this.opts.legalMoves(sq).length) {
      const wasSelected = this.selected === sq;
      this.selected = sq;
      this.dragging = { from: sq, piece: this.position[sq], wasSelected, moved: false, startX: e.clientX, startY: e.clientY };
      this._makeGhost(e);
      this._render();
      e.preventDefault();
    } else {
      this.selected = null;
      this._render();
    }
  }

  _makeGhost(e) {
    const size = this.squaresEl.getBoundingClientRect().width / 8;
    const g = document.createElement("div");
    g.className = "ghost";
    g.style.width = g.style.height = size + "px";
    g.innerHTML = pieceSvg(this.dragging.piece);
    document.body.appendChild(g);
    this.ghost = g;
    this._placeGhost(e);
  }
  _placeGhost(e) {
    if (!this.ghost) return;
    const s = parseFloat(this.ghost.style.width);
    this.ghost.style.left = e.clientX - s / 2 + "px";
    this.ghost.style.top = e.clientY - s / 2 + "px";
  }

  _move(e) {
    if (!this.dragging) return;
    if (Math.hypot(e.clientX - this.dragging.startX, e.clientY - this.dragging.startY) > 4) this.dragging.moved = true;
    this._placeGhost(e);
  }

  _editDown(e) {
    const sq = this._squareFromEvent(e);
    if (!sq) return;
    e.preventDefault();
    const tool = this.editor.getTool();
    if (e.button === 2 || tool === "erase") {          // right-click or eraser removes
      if (this.position[sq]) { delete this.position[sq]; this._editChanged(); }
      return;
    }
    if (e.button !== 0) return;
    if (tool === "move") {
      if (!this.position[sq]) return;
      this.dragging = { from: sq, piece: this.position[sq], moved: false, startX: e.clientX, startY: e.clientY };
      this._makeGhost(e);
      this._render();
      return;
    }
    // a piece tool: place it, or remove it if the same piece is already there
    if (this.position[sq] === tool) delete this.position[sq];
    else this.position[sq] = tool;
    this._editChanged();
  }

  _editChanged() {
    this._render();
    this.editor.onChange(this.getPiecesMap());
  }

  _editUp(e, d) {
    const sq = this._squareFromEvent(e);
    if (sq === d.from) { this._render(); return; }
    if (d.from) delete this.position[d.from];        // dropped off the board = deleted
    if (sq) this.position[sq] = d.piece;
    this._editChanged();
  }

  _up(e) {
    if (!this.dragging) return;
    const d = this.dragging;
    if (this.editor) {
      this.dragging = null;
      if (this.ghost) { this.ghost.remove(); this.ghost = null; }
      this._editUp(e, d);
      return;
    }
    this.dragging = null;
    if (this.ghost) { this.ghost.remove(); this.ghost = null; }
    const sq = this._squareFromEvent(e);
    if (sq && sq !== d.from) {
      const moves = this.opts.legalMoves(d.from).filter((m) => m.to === sq);
      if (moves.length) { this._tryMove(d.from, sq, moves); return; }
    }
    if (sq === d.from && d.wasSelected && !d.moved) this.selected = null; // second click deselects
    this._render();
  }

  _tryMove(from, to, moves) {
    if (moves.some((m) => m.promotion)) {
      this._askPromotion(from, to);
      return;
    }
    this.selected = null;
    this.opts.onMove(from, to);
  }

  _askPromotion(from, to) {
    const color = this.position[from][0];
    this.promoPending = true;
    const el = this.promoEl;
    el.innerHTML = "";
    const [x, y] = this._xy(to);
    const down = y === 0; // stack toward the board centre
    ["q", "n", "r", "b"].forEach((p, i) => {
      const b = document.createElement("button");
      b.className = "promo-piece";
      b.style.left = x * 12.5 + "%";
      b.style.top = (down ? y + i : y - i) * 12.5 + "%";
      b.innerHTML = pieceSvg(color + p);
      b.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        this._hidePromo();
        this.selected = null;
        this.opts.onMove(from, to, p);
      });
      el.appendChild(b);
    });
    el.classList.remove("hidden");
    el.onpointerdown = (ev) => { ev.stopPropagation(); this._hidePromo(); this.selected = null; this._render(); };
  }

  _hidePromo() {
    this.promoPending = false;
    this.promoEl.classList.add("hidden");
    this.promoEl.innerHTML = "";
  }
}

function pieceSvg(p) {
  return `<svg class="piece" viewBox="0 0 40 40"><use href="#${p}"></use></svg>`;
}

// "wk"/"bp"-style map from the board part of a FEN.
function parseFenBoard(fen) {
  const rows = fen.split(" ")[0].split("/");
  const pos = {};
  rows.forEach((row, r) => {
    let c = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) c += +ch;
      else {
        const color = ch === ch.toUpperCase() ? "w" : "b";
        pos[FILES[c] + (8 - r)] = color + ch.toLowerCase();
        c++;
      }
    }
  });
  return pos;
}

// Board part of a FEN from a "wk"/"bp"-style map.
export function piecesToFenBoard(pos) {
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let row = "", empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = pos[FILES[c] + r];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p[0] === "w" ? p[1].toUpperCase() : p[1];
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join("/");
}

export { parseFenBoard };
