CHESSCRAFT — Chrome extension
=============================

Full-strength Stockfish 19 (NNUE, multi-threaded) running entirely on your computer.
No sign-up and no servers of our own. The only thing it sends out is your chess.com name, to chess.com,
to get your public list of games. Pictures and positions stay on your computer.

INSTALL (Chrome, Edge, Brave, Arc — any Chromium browser)
1. Unzip this folder somewhere permanent (e.g. Documents/chesscraft). Don't delete it afterwards.
2. Go to chrome://extensions
3. Turn on "Developer mode" (top-right toggle).
4. Click "Load unpacked" and pick the unzipped folder (the one containing manifest.json).
5. Go to chess.com. The panel is in the bottom-right corner.
6. Pin the yellow moon pawn icon. On chess.com it shows/hides the panel. Anywhere else it opens ChessCraft as a full page.

THE PANEL ON CHESS.COM
- Drag the top bar to move it, drag any edge or corner to resize it. Double-click the bar to reset it.
- "-" shrinks it to a small moon pawn button. The arrow button on the start screen opens it full size in a tab.
- Your board and your game are kept when you move between chess.com pages.
- It never reads the board. During a game against another person it turns itself off,
  and comes back when the game is over. The full page pauses too. Bot games don't turn it off.

FIND THE BEST MOVE
- Drag pieces anywhere, or tap a piece and then a square. Drag a piece off the board to remove it.
- Black pieces are above the board, white pieces below. "Erase" removes one piece, "Clear" removes all.
- Set whose turn it is. The green arrow is the best move, the two blue ones are the next best. Tap a move to play it.
- Under the board it says who is picking the move. Tap it to see what other players would do, from a 300 beginner
  to Magnus level (2850). Green is still the best move, whoever is picking. The
  1500 level is trained on real games; the others are good guesses, and none copy one person's style.
- A legal move for the side to play counts as a move and switches the turn. Any other drag just places the piece.
- The bar on the left shows who is ahead.

CHECK MY GAME
- Type your chess.com username and your latest games are listed. It's remembered until you press "Not you?".
- Games you played against the computer here are in the list too.
- Games are checked once and remembered, so opening one again is instant.
- Every move gets a rating (brilliant, great, best ... mistake, blunder), why, and what was better.
- "Start review" plays the whole game like a video, slowing down at your key moments: brilliant and great moves,
  mistakes, misses and blunders. Pause, the arrows or touching the board stop it any time.
- "Next" goes to your next key moment and waits there. The outer arrows go to the start and the end of the game.
- The results screen shows how close each side was to perfect. Tap a number to jump to those moves.
- Move any piece to try something else: it says if that's better or worse than what was played. Keep going as long
  as you like, for both sides, then "Back to game". The amber line on the side bar marks the real game.

USE A PICTURE (the "Use a picture" button in Find the best move, and under your games in Check my game)
- For a video, a book or someone else's game: paste a screenshot (Ctrl+V), drop it in, or choose a picture.
  "Grab it from another tab" lets you point at a tab instead. Then say whose turn it is.
- When you click the icon on another website, ChessCraft takes one picture of the page you were on and looks for a
  chess board. The picture stays in memory on your computer and is deleted right after. It never does this on sites
  where people play live chess.
- It reads flat boards on a screen or in print, not photos of a real wooden board.
- Have the moves as text? "I have the moves as text" takes a game (PGN) or a position (FEN).

PLAY THE COMPUTER
- Pick a side and one of five levels, from Easy to Unbeatable (full strength).
- Undo, Hint and Give up are under the board. Leaving mid-game is fine: "Play the computer" brings it back.

SETTINGS (on the start screen)
- Computer power: how much of your computer Stockfish may use. It only works while it is thinking, and it lets go
  of its memory when you haven't used it for a couple of minutes.

Credits / licenses
- Stockfish 19 via stockfish.js (GPL-3.0) — see engine/COPYING-stockfish.txt
- Player levels: Maia chess networks by CSSLab (GPL-3.0) — see human/LICENSE-maia.txt
- chess.js (BSD-2-Clause) — lib/
- Nunito font (SIL Open Font License 1.1) — see fonts/LICENSE-nunito.txt
- Chess pieces: drawn for ChessCraft
- Opening names: lichess-org/chess-openings, public domain (CC0)
