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
- "-" shrinks it to a small moon pawn button. The arrow button on the start screen, or in a review, opens it full
  size in a tab.
- Your board and your game are kept when you move between chess.com pages.
- During a game against another person on chess.com it turns itself off, and comes back when the game is over.
  The full page pauses too. Bot games don't turn it off. Only games that are already finished may still be checked in
  the background meanwhile (see CHECK MY GAME), and nothing of that is shown until your game is over.
- Playing a bot or a coach? Switch on "Hints" (in the top bar, or next to the small button when it's minimized) and
  the best moves are drawn right on the game board when it's your turn. It reads the pieces from the page itself, so
  there's nothing to share. It only does that on those pages, and only while Hints or "See my screen" is on.
- For finished games, study and practice only. Using an engine in a game against another person, Daily games
  included, breaks chess.com's rules and can get your account closed.

FIND THE BEST MOVE
- Drag pieces anywhere, or tap a piece and then a square. Drag a piece off the board to remove it.
- Black pieces are above the board, white pieces below. "Erase" removes one piece, "Clear" removes all.
- Set whose turn it is. The green arrow is the best move, the two blue ones are the next best. Tap a move to play it.
- Under the board it says who is picking the move. Tap it to see what other players would do, from a 300 beginner
  to world class (2850). Green is still the best move, whoever is picking. The
  1500 level is trained on real games; the others are good guesses, and none copy one person's style.
- A legal move for the side to play counts as a move and switches the turn. Any other drag just places the piece.
- Any mix of pieces works, even no king: a side without one loses when its last piece is gone. Stockfish can't play
  boards like that, so a small engine of our own does. It is weaker, and doesn't suggest castling.
- The bar on the left shows who is ahead.

CHECK MY GAME
- Signed in on chess.com? Your latest games are listed by themselves. If not, type your username. It's only sent
  to chess.com and saved on this computer. "Not you?" and then "Forget me and my games" deletes it, and it stays
  forgotten until you type a name or press "Find me automatically".
- Games you played against the computer in an older version are in the list too.
- As soon as you finish a game against a person, it's checked in the background, so it's ready when you open it. That
  starts once chess.com lists the game. Your two newest games are checked this way, one at a time, never with more of your
  computer than "Balanced", and it waits whenever you need the engine yourself. Older games are checked when you open them.
- The last 30 games you checked are remembered, so opening one again is instant.
- Every move gets a rating (brilliant, great, best ... mistake, blunder) and why.
  The colors and signs match the ones chess.com uses: green is good, tan is a book move, red is a blunder.
- "Start review" plays the whole game like a video, slowing down at your key moments: brilliant and great moves,
  mistakes, misses and blunders. Pause, the arrows or touching the board stop it any time.
- On chess.com, picking a game also opens it there. Ratings and arrows are then drawn on chess.com's own board, and the
  panel explains each move and lists them all. Step through the game on either side, the other one follows.
- The bar left of that board shows who's winning. 1.4 is about a pawn and a half ahead, M5 is checkmate in 5 moves.
- What if? Move a piece on chess.com's board: your move gets a rating, and the green arrow is the best answer to it.
- Want ChessCraft's own board instead? The arrow button in the top bar opens the review full size in a tab.
- "Next" goes to your next key moment and waits there. The outer arrows go to the start and the end of the game.
- The results screen shows how close each side was to perfect. Tap a number to jump to those moves.
- Move any piece to try something else: it says if that's better or worse than what was played. Keep going as long
  as you like, for both sides, then "Back to game". The amber line on the side bar marks the real game.

USE A PICTURE (the "Use a picture" button in Find the best move, and under your games in Check my game)
- For a video, a book or someone else's game: paste a screenshot (Ctrl+V), drop it in, or choose a picture.
  "Grab it from another tab" lets you point at a tab instead.
- "See my screen", next to "Use a picture", skips the screenshot: pick a tab or window and press Share. It shows the best
  move, then keeps watching: when a piece moves there, the board and the best move here follow. It only asks whose
  turn it is when the picture doesn't show that. "Stop" ends it, and so does leaving Find the best move, or a live
  game against a person starting on chess.com. Minimizing the panel doesn't. For bots, puzzles, videos and finished games only.
- Optional, and off until you turn it on at the bottom of that screen: when you click the icon on another website,
  ChessCraft takes one picture of the page you are on and looks for a chess board. The picture stays in memory on
  your computer and is deleted right after. It skips the live chess sites we know of.
- It reads flat boards on a screen or in print, not photos of a real wooden board.
- Have the moves as text? "I have the moves as text" takes a game (PGN) or a position (FEN).

SOLVE PUZZLES
- In the panel on chess.com, the puzzle is set up on chess.com's own analysis board. Move the pieces there and the panel
  says if you got it. Picking a puzzle opens that board if you're on another page, and replaces what was on it.
  chess.com's own analysis is switched off meanwhile, because it shows the answer, and back on when you leave Puzzles.
  Press New on chess.com to get that board back: the puzzle then moves into the panel. In an opening, leave Puzzles instead.
- The full page has its own board, so nothing happens on chess.com.
- Checkmate in 1 and Fork: 1000 puzzles each, from real games, easiest first. The other side moves, then you find the
  move. One right move solves it, and any checkmate counts.
- Trap the queen: 295 puzzles, two moves each. Trap her, then take her. Whatever the other side plays, she is lost.
- Openings: 53 well known ones, 25 as White and 28 as Black. Play your side's moves from the first one on, the other side
  answers. Hint shows the whole move, and Give up plays the line for you. Play one through without a mistake or a hint
  and it gets a tick in the list. They don't change your rating.
- From your games: the mistakes ChessCraft found when you used Check my game, newest first. Find what you missed. The
  last 200 are kept. A move that is just as good as the best one counts too.
- Beat the clock: two minutes and three lives, a mix of checkmates, forks and queen traps, harder as you go. The clock starts when you
  start moving, and waits while the board is hidden.
- Your rating goes up when your first answer is right and down when it isn't: more for a hard puzzle, less for an easy
  one, and half with a hint. It starts at 400. Beat the clock doesn't change it. It's ChessCraft's own, not your chess.com rating.
- In a puzzle, Hint shows which piece to move. Undo takes back a wrong move. Give up plays the answer.

SETTINGS (on the start screen)
- Computer power: how much of your computer Stockfish may use. It only works while it is thinking, and it lets go
  of its memory when you haven't used it for a couple of minutes.

KEYBOARD
- Tab to the board, move with the arrow keys, press Enter to pick a piece up and Enter again to put it down.
  Escape lets go. While you look through a game, the left and right arrows step through the moves.

PRIVACY
- See PRIVACY.txt.

LICENSE AND SOURCE CODE
ChessCraft is free software under the GNU General Public License, version 3 (LICENSE.txt). It comes with ABSOLUTELY
NO WARRANTY. Its own code is not minified: the files in this folder are the source code.
- Stockfish 19, as Stockfish.js v19.0.2, not modified, GPL-3.0 (engine/COPYING-stockfish.txt). Stockfish.js (c) 2026
  Chess.com, LLC, based on Stockfish by T. Romstad, M. Costalba, J. Kiiski, G. Linscott and others.
  Source: https://github.com/nmrugg/stockfish.js/tree/v19.0.2
  Authors: https://github.com/official-stockfish/Stockfish/blob/master/AUTHORS
- Player levels: Maia chess networks by CSSLab, University of Toronto, GPL-3.0 (human/LICENSE-maia.txt), converted to
  12-bit weights without the value head. Originals: https://github.com/CSSLab/maia-chess
- chess.js 1.4.0 by Jeff Hlywa, BSD-2-Clause (lib/LICENSE-chess.js.txt)
- Nunito font, SIL Open Font License 1.1 (fonts/LICENSE-nunito.txt). The letter shapes in letters.js are from it too.
- Opening names: lichess-org/chess-openings, public domain (CC0)
- Puzzles: a small part of the Lichess puzzle database (database.lichess.org), public domain (CC0)
- Reading boards from pictures: made for ChessCraft, GPL-3.0. Credits in vision/README.txt
- Chess pieces: drawn for ChessCraft

ChessCraft is an independent project. It is not affiliated with, endorsed by or sponsored by Chess.com, LLC, the
Stockfish developers, CSSLab or Lichess. Their names are trademarks of their owners and are only used to say what
ChessCraft works with.
