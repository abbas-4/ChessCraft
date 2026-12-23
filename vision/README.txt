Reading a board from a picture
==============================

pieces.bin   a small neural net that says what stands on one square (empty, or one of 12 pieces).
coords.bin   a smaller one that reads the 1-8 and a-h printed at the edge of a board, to tell which way up it is.

Both were made for ChessCraft from nothing, run in plain JavaScript (js/vision.js) on this computer, and are
GPL-3.0 like the rest of ChessCraft. Numbers are 16-bit floats.

What they learned from
----------------------
Only drawn boards: pieces on many board colours and textures, then arrows, highlights, dots, letters, a mouse pointer,
blur, dimming and heavy compression. No screenshot and no chess.com picture was used for training. About a quarter of
the boards used a piece set below as it is. The rest used restyled and mixed versions of them, and pieces drawn by our
own code. The nets hold no pictures. The credits are here because the authors deserve them.

From lila (lichess.org), github.com/lichess-org/lila, public/piece and public/images/board:
  cburnett, mono      Colin M.L. Burnett, Thibault Duplessis      GPLv2+
  merida              Armando Hernandez Marroquin                 GPLv2+
  mpchess             Maxime Chupin                               GPLv3+
  chessnut            Alexis Luengas                              Apache 2.0
  fantasy, spatial, celtic   Maurizio Monge                       MIT
  pirouetti, letter, pixel, governor, board pictures   pirouetti, usolando, therealqtpi, the lila authors   AGPLv3+
  rhosgfx             RhosGFX                                     CC0 1.0
  kiwen-suwi          neverRare                                   CC BY 4.0
  firi                James Faure                                 CC BY 4.0
  totoy, kosal        Kosal Sen                                   CC BY 4.0
  papercut            Nikolay Anzarov                             CC BY 4.0
From elsewhere:
  fancy, simple       GNOME Chess                                 GPLv3+
  metaltops           PyChess                                     GPL
  mindthecheck (two sets)   Massimo Quagliani (MindTheCheck)      CC BY-SA 4.0
  svelte-chess        Daniel Sharkov                              MIT
  Staunton-Pieces     James Clarke                                MIT
  chess icons         Font Awesome Free                           CC BY 4.0
  chess signs from the fonts DejaVu Sans, GNU FreeFont, Noto Sans Symbols 2 (their free font licences)
  numbers and letters for coords.bin: common free fonts (Google Fonts, Liberation, TeX Gyre, Inter and others)
All of them were redrawn at small size and changed as described above.

Used only to test, never to train, and not included: the lila sets under CC BY-NC-SA (california, caliente, maestro,
fresca, cardinal, icpieces, gioco, tatiana, staunty, dubrovny, cooke, monarchy, xkcd, minimal-warmth, chessboart).
Sets marked only "freeware", or with no licence, were not used at all.

Real screenshots from public GitHub projects were used to test the result. None are included.
