# ChessCraft

A Chrome extension that adds a simple chess helper to the corner of chess.com. It runs Stockfish 19 on your own computer, so nothing is sent anywhere.

- **Find the best move:** set up any position by dragging pieces and see the best move.
- **Check my game:** paste a finished game and see where it went wrong.
- **Play the computer:** five levels, from Easy to Unbeatable.

It switches itself off during live games against other people.

### Install

1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that contains `manifest.json`.

See [README.txt](README.txt) for how to use each feature.

## License

ChessCraft is licensed under the [GNU GPL v3](LICENSE). Bundled third-party work keeps its own license:

- Stockfish 19 via [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL-3.0. Engine source: [Stockfish](https://github.com/official-stockfish/Stockfish).
- chess.js: BSD-2-Clause, see `lib/LICENSE-chess.js.txt`
- Chess pieces by Cburnett: CC BY-SA 3.0, sprite from cm-chessboard (MIT)
