CHESSCRAFT — Chrome extension
=============================

Full-strength Stockfish 19 (NNUE, multi-threaded) running entirely on your computer.
No accounts, no servers, nothing leaves your browser.

INSTALL (Chrome, Edge, Brave, Arc — any Chromium browser)
1. Unzip this folder somewhere permanent (e.g. Documents/chesscraft). Don't delete it afterwards.
2. Go to chrome://extensions
3. Turn on "Developer mode" (top-right toggle).
4. Click "Load unpacked" and pick the unzipped folder (the one containing manifest.json).
5. Go to chess.com. The panel is in the bottom-right corner.
6. Pin the green knight icon: it shows/hides the panel, or takes you to chess.com from another site.

THE PANEL ON CHESS.COM
- Drag the top bar to move it, drag any edge or corner to resize it. Double-click the bar to reset it.
- "-" shrinks it to a small knight button. The arrow button on the start screen opens it full size in a tab.
- Your board and your game are kept when you move between chess.com pages.
- It never reads the chess.com board. During a game against another person it turns itself off,
  and comes back when the game is over. Bot games don't turn it off.

FIND THE BEST MOVE
- Drag pieces anywhere, or tap a piece and then a square. Drag a piece off the board to remove it.
- Black pieces are above the board, white pieces below. "Erase" removes one piece, "Clear" removes all.
- Set whose turn it is. The arrow shows the best move and "Play it" plays it.
- A legal move for the side to play counts as a move and switches the turn. Any other drag just places the piece.
- The bar on the left shows who is ahead.

CHECK MY GAME
- Pick a game you played here, or paste one (chess.com and lichess "Copy PGN" both work).
- It finds your mistakes and shows what was better. Use the arrows or the slider to see every move.
- Pasting a position (FEN) opens it on the "Best move" board.

PLAY THE COMPUTER
- Pick a side and one of five levels, from Easy to Unbeatable (full strength).
- Undo, Hint and Give up are under the board. Leaving mid-game is fine: "Play the computer" brings it back.

SETTINGS (on the start screen)
- Computer power: how much of your computer Stockfish may use.

Credits / licenses
- Stockfish 19 via stockfish.js (GPL-3.0) — see engine/COPYING-stockfish.txt
- chess.js (BSD-2-Clause) — lib/
- Piece set: Cburnett (CC BY-SA 3.0), sprite from cm-chessboard (MIT)
