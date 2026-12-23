STOCKFISH LAB — Chrome extension
================================

Full-strength Stockfish 19 (NNUE, multi-threaded) running entirely on your computer.
No accounts, no servers, nothing leaves your browser.

INSTALL (Chrome, Edge, Brave, Arc — any Chromium browser)
1. Unzip this folder somewhere permanent (e.g. Documents/stockfish-lab). Don't delete it afterwards.
2. Go to chrome://extensions
3. Turn on "Developer mode" (top-right toggle).
4. Click "Load unpacked" and pick the unzipped folder (the one containing manifest.json).
5. Pin the green knight icon, then click it to open Stockfish Lab in a tab.

PLAY
- Pick your side, engine strength (Maximum = no limits) and how long it thinks per move.
- More think time = stronger. Click or drag pieces to move.
- Take back, resign, and after the game hit "Review game" for a full breakdown.
- Your game is saved if you close the tab.

ANALYZE
- Paste any PGN (chess.com / lichess "Copy PGN" works), a FEN, or open a .pgn file.
- Arrow keys step through moves, F flips the board.
- Engine shows the top 1–5 lines with arrows; click a line to play its first move.
- Make your own moves on the board to explore side lines; "Back to game" returns.
- "Run review" grades every move (best / excellent / good / inaccuracy / mistake / blunder),
  gives each side an accuracy score, and draws an evaluation graph you can click.

SET UP ANY POSITION (Analyze tab → "✎ Edit board" or "Set up a position")
- Click a piece in the palette, then click squares to drop it (click again to remove it).
- Or drag pieces from the palette straight onto the board.
- "Move" tool: drag pieces anywhere. Drag a piece off the board, right-click it,
  or use the Eraser to delete it.
- Set whose turn it is and castling rights; Stockfish shows the best move live as you build.
- "Analyze this position" lets you play moves for both sides from there;
  "Play Stockfish from here" starts a game against the engine from that position.

SETTINGS (gear icon)
- Threads: more = stronger/faster. Defaults to your core count minus one.
- Hash: bigger helps long thinks. 256 MB is a good default.

Credits / licenses
- Stockfish 19 via stockfish.js (GPL-3.0) — see engine/COPYING-stockfish.txt
- chess.js (BSD-2-Clause) — lib/
- Piece set: Cburnett (CC BY-SA 3.0), sprite from cm-chessboard (MIT)
