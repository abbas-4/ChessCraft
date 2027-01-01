# ChessCraft

A Chrome extension that adds a simple chess helper to the corner of chess.com. It runs Stockfish 19 on your own computer. The only thing it sends out is your chess.com name, to chess.com, to list your games.

- **Find the best move:** set up any position, with any mix of pieces, and see the three best moves, or what a beginner or a grandmaster would play.
- **Check my game:** lists your chess.com games. It finds your username if you're signed in, or you can type it. Every move gets a rating, from brilliant to blunder, with why it was good or bad. See how accurate each side was, and try other moves. Your two newest games are checked in the background after you finish a game, so they're ready when you open them.
- **Use a picture:** paste a screenshot of a board from a video or book and get the best move. Or press **See my screen** and share a tab: ChessCraft follows the board there and updates the best move as pieces move.
- **Hints:** playing a bot or a coach on chess.com? Switch on Hints and the best moves are drawn right on the game board.
- **Solve puzzles:** about 2,300 real puzzles: checkmate in 1, forks and trapping the queen. Play through 53 openings. Practice the moves you missed in your own games, or race the clock with three lives. On chess.com you solve them on chess.com's own board. Right answers raise your puzzle rating, wrong ones lower it.

It switches itself off during live games against other people on chess.com. It can't detect live games on other sites, so don't use it there: that's cheating. See [PRIVACY.txt](PRIVACY.txt) for what it reads and where it goes.

### Install

1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.

See [README.txt](README.txt) for how to use each feature.

## License

ChessCraft is licensed under the [GNU GPL v3](LICENSE.txt). Bundled third-party work keeps its own license:

- Stockfish 19 via [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL-3.0. Engine source: [Stockfish](https://github.com/official-stockfish/Stockfish).
- Player levels: [Maia](https://github.com/CSSLab/maia-chess) networks by CSSLab: GPL-3.0, see `human/LICENSE-maia.txt`
- chess.js: BSD-2-Clause, see `lib/LICENSE-chess.js.txt`
- [Nunito](https://github.com/googlefonts/nunito) font: SIL Open Font License 1.1, see `fonts/LICENSE-nunito.txt`
- Chess pieces: drawn for ChessCraft
- Opening names: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), public domain (CC0)
- Puzzles: [Lichess puzzle database](https://database.lichess.org/#puzzles), public domain (CC0)
