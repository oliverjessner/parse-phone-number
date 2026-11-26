# Runtime and browser compatibility

The supported Node.js minimum is **26.0.0**. The complete 66-test suite passed on the actual Node.js 26.0.0 binary, including the complete upstream example corpus, metadata reproduction, documentation integrations, editing and extraction regressions. The reference development runtime is Node.js **26.13.1**, V8 **14.6.202.34-node.40**. Both use native ES modules without transpilation or polyfills.

## ECMAScript 2026

The implementation uses `Map.prototype.getOrInsertComputed()` to group calling-code metadata inside an isolated parser instance. It is part of the adopted [ECMAScript 2026 specification, section 24.1.3.8](https://tc39.es/ecma262/2026/#sec-map.prototype.getorinsertcomputed). This is a runtime requirement, checked on every tested engine; no proposal-only API is used.

Iterator helpers and `Array.fromAsync()` were considered. The parsing and input algorithms need explicit short-circuiting and source positions, while the metadata generator already operates on in-memory arrays. Ordinary iteration expresses those operations directly. The library consequently adds no unused feature requirement merely to target a newer language edition.

The core and extensions contain no Node-specific runtime imports, DOM access, environment variables or network calls. Development scripts use native Node APIs. All runtime code is JavaScript; declaration files describe the public API for TypeScript consumers. TypeScript 5.9.3 checked a strict NodeNext consumer installed from the actual npm tarball.

## Verified browser engines

On 2026-11-26, Playwright **1.65.1** tested native browser module imports directly from the local source modules:

| Engine | Exact tested version | Result |
| --- | --- | --- |
| Chromium / Chrome for Testing | 159.0.8154.6 | Passed |
| Playwright Firefox | 159.0 | Passed |
| Playwright WebKit | 27.2 | Passed |

Every engine passed the required Map helper check, parsing and strict validation, factory/full-entry agreement, significant Italian leading zeros, extraction with original UTF-16 positions, input editing, live typing and backspace, copying a reproduction, and a 375-pixel viewport without horizontal overflow. Chromium's automated context grants clipboard-write permission. No page errors, failed HTTP responses or external network requests were observed. The desktop and narrow Chromium screenshots were opened and visually inspected.

These are tested engine versions rather than a claim about the oldest possible browser. Older browsers, real iOS/Android devices, installed Safari and other JavaScript runtimes remain untested. WebKit identifies the Playwright engine, independently of installed Safari. Clipboard access also follows the browser's secure-context and permission rules; the playground reports when it is unavailable.

## Reproduce

From the repository:

```sh
npm ci
npm test
npm exec --yes --package=node@26.0.0 -- node --test tests/*.test.js
npx playwright install chromium firefox webkit
npm run browser:check
npm run package:verify
```

The browser check starts and closes its own local server and browser processes. It leaves screenshots and the exact engine results in `reports/`. `reports/browsers.json` and `reports/runtime-minimum.json` record the measured runs; `reports/node-26.0.0.tap` retains the minimum-runtime test output. No browser download or development tool is needed by a package consumer.
