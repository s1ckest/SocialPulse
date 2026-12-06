# Third-party notices

SocialPulse's own source code is MIT licensed (see `LICENSE`). It depends on the open-source packages below. They are installed through npm and are **not** copied into this repository; each keeps its own license, found in `node_modules/<package>/LICENSE` after `npm install`.

## Runtime dependencies (server)

| Package | License | Use |
| --- | --- | --- |
| [Express](https://github.com/expressjs/express) | MIT | HTTP server and JSON API. |
| [Papa Parse](https://github.com/mholt/PapaParse) | MIT | CSV parsing (in the browser for imports, on the server for the bundled example data). |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | Renders report HTML to PDF in headless Chromium. |

The database is SQLite through Node's built-in `node:sqlite` module, so no extra database package is installed. SQLite is in the public domain.

## Bundled into the web app (`dist/web`)

`npm run build` bundles these into the JavaScript served to the browser. If you redistribute a built copy, keep their notices. Vite preserves license comments that the packages include.

| Package(s) | License |
| --- | --- |
| React, React DOM, scheduler, react-is | MIT |
| [Recharts](https://github.com/recharts/recharts) and its dependencies: Redux Toolkit, Redux, react-redux, redux-thunk, Reselect, Immer, es-toolkit, decimal.js-light, eventemitter3, tiny-invariant, use-sync-external-store | MIT |
| d3-array, d3-color, d3-format, d3-interpolate, d3-path, d3-scale, d3-shape, d3-time, d3-time-format, d3-timer, internmap (via Recharts) | ISC |
| d3-ease (via Recharts) | BSD-3-Clause |
| victory-vendor (via Recharts) | MIT, ISC and BSD-3-Clause |
| Papa Parse | MIT |

## Browser binary

`npm run setup:browser` downloads a Chromium build from the Playwright project. Chromium is distributed under the BSD-3-Clause license and includes third-party components under their own licenses; see the downloaded build's `LICENSE` files and `about:credits`.

## Development dependencies

Vite (MIT), @vitejs/plugin-react (MIT), TypeScript (Apache-2.0), Vitest (MIT) and the `@types/*` packages (MIT). They are used to build and test the project and are not shipped in `dist/web`.

## Example data

The example CSV files in `src/web/public/samples/` and the fixtures in `fixtures/` are synthetic. `scripts/generate-sample.ts` generates them with a seeded random generator. They contain no data from any real account. The fixture column headers copy the layout of common platform exports so that column matching can be tested; platform names are used only to describe those formats.
