# Third-party work in this repository

| Part | Where | Licence |
|-|-|-|
| [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438, minified, with the changes described below | `engine/vendor/pdfjs` | Apache-2.0 |
| Character maps, standard fonts and image decoders shipped with pdf.js | `engine/vendor/pdfjs/cmaps`, `standard_fonts`, `wasm` | see the licence files in each folder |
| [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 and its WebAssembly build of [Tesseract](https://github.com/tesseract-ocr/tesseract), with one change described below | `engine/vendor/tesseract` | Apache-2.0 |
| [fflate](https://github.com/101arrowz/fflate) 0.8.4 | `engine/vendor/fflate.js` | MIT |
| [Tesseract models](https://github.com/tesseract-ocr/tessdata_best) `script/Arabic` and `eng`, with the changes described below | `engine/models` | Apache-2.0 |
| Letter statistics computed from [wordfreq](https://github.com/rspeer/wordfreq) | `engine/src/text/model.js` | CC BY-SA 4.0 |
| [Changa](https://github.com/eliheuer/changa-vf), © 2018 The Changa Project Authors | `fonts/changa-*` | SIL Open Font License 1.1, in `fonts/OFL.txt` |
| [Readex Pro](https://github.com/ThomasJockin/readexpro), © 2019 The Readex Pro Project Authors | `fonts/readex-pro-*` | SIL Open Font License 1.1, in `fonts/OFL.txt` |

**Changes to pdf.js.** The worker passes `/ActualText` on with the marked-content operator, because Chrome and Google Docs keep the letters of Arabic ligatures there. Both files begin with two functions that phones on iOS 16 lack. The worker also refuses font tables, colour meshes and compressed data without end, which small hostile files use to hang a reader, and reports a picture that is too large instead of dropping it silently.

**Change to tesseract.js.** The worker named a model that arrives as data by its data instead of by its code; it now uses the code.

**Changes to the models.** The word lists were removed, which makes them small and no less accurate. The Arabic model was then trained further, from the official `script/Arabic` model, on 430 computer-made pages (sentences from Arabic Wikipedia and words from wordfreq, set in 40 fonts and aged like scans), because the original cannot read Arabic digits (٠١٢٣٤٥٦٧٨٩) and lacks the Arabic comma.

The character maps, the standard fonts and the models are packed into scripts (`pack.js`), which keeps the number of files small.
