# Third-party work in this repository

| Part | Where | Licence |
|-|-|-|
| The file reader of [naqi](https://github.com/Qassim-Eng-Guide/naqi), with the changes described below | `engine/src` | MIT |
| [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438, minified, with the changes that naqi describes | `engine/vendor/pdfjs` | Apache-2.0 |
| Character maps, standard fonts and image decoders shipped with pdf.js | `engine/vendor/pdfjs/cmaps`, `standard_fonts`, `wasm` | see the licence files in each folder |
| [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 and its WebAssembly build of [Tesseract](https://github.com/tesseract-ocr/tesseract), with the change that naqi describes | `engine/vendor/tesseract` | Apache-2.0 |
| [fflate](https://github.com/101arrowz/fflate) 0.8.4 | `engine/vendor/fflate.js` | MIT |
| [Tesseract models](https://github.com/tesseract-ocr/tessdata_best) `script/Arabic` (trained further for naqi) and `eng` | `engine/models` | Apache-2.0 |
| Letter statistics computed from [wordfreq](https://github.com/rspeer/wordfreq) | `engine/src/text/model.js` | CC BY-SA 4.0 |
| [Changa](https://github.com/eliheuer/changa-vf), © 2018 The Changa Project Authors | `fonts/changa-*` | SIL Open Font License 1.1, in `fonts/OFL.txt` |
| [Readex Pro](https://github.com/ThomasJockin/readexpro), © 2019 The Readex Pro Project Authors | `fonts/readex-pro-*` | SIL Open Font License 1.1, in `fonts/OFL.txt` |

**Changes to the reader.** For photographed exams, `engine/src/picture.js`, `picture-worker.js`, `ocr.js`, `read-picture.js` and `images.js` clean a sheet of paper (light, folds, highlighter) and tell where every word stands, and `engine/src/layout/columns.js`, `layout/page.js` and `pdf/read.js` read exam papers line by line, with their options and columns. `engine/src/env-browser.js` hands a PDF to pdf.js piece by piece, only the parts that it asks for, and lets the caller pass more options to it. `engine/src/text/arabic.js` joins runs of blanks before anything else. The character maps, the standard fonts and the models are packed into scripts (`pack.js`), which keeps the number of files small.
