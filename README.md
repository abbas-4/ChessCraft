# ChessCraft
An intelligent chess analysis platform that reviews your games move by move, identifies mistakes and missed opportunities, evaluates positions, and provides insights to help you understand your decisions and improve your chess.


## Stockfish Lab

This repository contains Stockfish Lab, a Chrome extension that runs Stockfish 19 locally. Use it to analyze games (PGN or FEN), get a full game review, set up custom positions, or play against the engine.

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
