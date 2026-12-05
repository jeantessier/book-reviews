# node_mongo: update dependencies past the mongoose/Jest breakage

## Intent

Routine `npm update` in `node_mongo` is blocked: with mongoose 9.13.2 every Jest
model test times out. Unblock the update with the smallest test-only change.

## Root cause

mongoose 9.13 brings mongodb driver 7.9.1, whose `resolveRuntimeAdapters` loads
`os` via dynamic `import('os')`. Jest's CommonJS sandbox rejects dynamic import
without `--experimental-vm-modules`; the driver squashes the error and sends an
empty client metadata document, MongoDB 8.2 rejects the handshake
(`Missing required sub-document 'driver'`), and server selection hangs until
Jest's 5 s hook timeout. Production (`npm start`) and Cypress are unaffected.

## Approaches

1. `NODE_OPTIONS=--experimental-vm-modules` for Jest scripts: fixes this and
   Faker 10, but experimental flag and warning noise on every run.
2. **Chosen:** pass `runtimeAdapters: { os: require('os') }` to
   `mongoose.connect` in `test/db.js`. One line, test-only, so the driver never
   reaches the dynamic import. Uses an option the driver marks experimental.
3. Hold mongoose at 9.8: no change now, same problem at the next update.

## Change

- `test/db.js`: `await mongoose.connect(url, { runtimeAdapters: { os: require('os') } })`
  with a short comment pointing at the cause.
- `npm update mongoose body-parser cypress` (mongoose 9.13.2, body-parser
  2.4.0, cypress 16.5.0), committed as the usual "Update dependencies"
  (`4d2e1bd`).

### Scope change: OpenTelemetry held back

The planned full `npm update` failed with a peer-dependency conflict:
`@opentelemetry/sdk-trace-node` tops out at 2.12.1 and requires
`@opentelemetry/api` `<1.10.0`, while `sdk-node` 0.302 and `exporter-zipkin` 3
require api 1.10. Decision: leave all OpenTelemetry packages at their current
versions and handle them separately. `sdk-trace-node` is declared in
`package.json` but imported nowhere (3.x appears to have renamed it
`sdk-trace`, which `sdk-node` now pulls in), so removing it is the likely fix.

## Verification

- `npx jest app_api/models`: 15/15 in 7 of 9 runs; each failure was a
  different, version-independent flaky test (see Follow-ups).
- `npm start` with `.env` crashes because the mongodb.net cluster can't be
  reached from the test machine; identical on mongoose 9.8, so not a
  regression. Against an in-memory MongoDB the app starts and connects on
  9.13. `GET /api/books` timed out on both 9.8 and 9.13 (likely the sandbox),
  so a real-database smoke test is still open.
- Cypress e2e not run (needs Docker stack).

## Non-goals and follow-ups

- Faker stays pinned at `^9.9.0` (approach 2 doesn't fix ESM loading).
- OpenTelemetry upgrade (see above).
- `allowScripts` is stale: lists `cypress@15.19.0` and
  `mongodb-memory-server@11.2.0`, installed are 16.5.0 and 11.4.0. Cypress 16's
  binary download was blocked; run `npm install-scripts approve cypress`
  before `npm run cypress:run`.
- Flaky tests:
  - `user.test.js` JWT regex `/\w+\.\w+\.\w+/` fails when the base64url
    token contains `-`.
  - `book.test.js` "adjusts timestamps" fails when both saves land in the
    same millisecond (`updatedAt` equals `createdAt`).
