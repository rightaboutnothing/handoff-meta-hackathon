# Handoff local engine API

**Send the question, never the data.** This API runs on this computer only. Production dispatch is disabled. The public API can return a redacted cloud proposal, but cannot send it. Paid evaluation is a separate, sealed Google-only process with the existing40USD sub-cap; no Meta API is available.

Implementation: `src/engine/service.mjs`. The model/analysis adapter is in `src/engine/local-adapters.mjs`. Do not confuse a passing HTTP contract test with measured answer quality; current measurements and readiness are recorded in `MORNING_REPORT.md` and `results/2026-11-02-engine-build/`.

## Starting and connecting

Run `node scripts/run-local-engine.mjs` from the repository after local runtime preflight. The engine binds **127.0.0.1 only**, using an available port. It writes the port, base URL and a newly generated local bearer token to `%LOCALAPPDATA%\Handoff\engine.json`. Never log, display, bundle or commit that file or token. Existing configurations are preserved privately before replacement. Shutdown closes the listener; startup persistence failure also closes it.

The native Muse/WebView2 host at `C:\PROJECTS\Handoff_App` should read this private file, then pass requests to the loopback service. Use WebView2 virtual origin `https://handoff.local`; browser development origins `http://127.0.0.1:4174` and `http://127.0.0.1:4173` are also allowed. Other browser origins, non-loopback Host headers and missing/wrong authorization are rejected. There is no wildcard CORS access. All endpoints require authorization, including health.

Required headers: `Authorization: Bearer <local engine token>` and, for POST, `Content-Type: application/json`. That local token is not a provider API key. Provider keys are never supplied by this app, returned by the API or read from .env by the engine.

## Requests

`POST /ask` accepts free text and optional explicitly selected absolute file paths. `POST /analyze` requires at least one selected file. The engine never scans a user's directories on its own.

```json
{
  "question": "Which synthetic jobs are scheduled on Saturday? Draft confirmations only.",
  "files": ["C:\\path\\to\\Handoff\\demo\\saturday-jobs\\jobs.csv"],
  "strategy": false,
  "stream": true,
  "requestId": "demo-jobs-first-view"
}
```

This is an illustrative contract example, not a measured result or a literal required path. Read the generated demo manifest for actual paths. CSV, XLSX, PDF, TXT and DOCX are supported subject to parser and size limits; unknown formats, forbidden paths, symlinks and unsafe SQL fail closed. Only explicitly supplied files can be loaded. The local model receives masked schema/samples, proposes bounded SQL and explains computed tables. It does not calculate totals over source rows itself. SMS/email outputs are drafts; there is no message-sending endpoint.

`requestId` is optional but recommended. Simultaneous identical requests share an in-flight promise; changing its payload returns409. Completed requests re-enter the private owner, which verifies selected-file content hashes before reusing its encrypted checkpoint. The HTTP layer never caches completed answers by file path alone. This is not a durable paid-request permit. Paid evaluation has its own persistent result cache and ledger. Limits:1MiB JSON request body,16,384 question characters,20 selected files. Unknown request fields, including dispatch overrides, are rejected.

The returned object includes `requestId`, `dispatchEnabled:false` and the analysis result. Available result fields include route/status, findings, supporting computed tables, drafts, SQL/code, layer decisions, confidence, numeric-grounding verdict, local latency, token counters, and a redacted `whatWouldSend` proposal when appropriate. A proposal is not a cloud call. Missing measurements stay pending; fields must not be interpreted as measured zeros. Private originals and token mappings are not returned in service history or written to public logs.

An authenticated health response with an explicitly selected Meta local stack has this shape (illustrative API contract, not an answer-quality measurement):

```json
{
  "service": "Handoff local engine",
  "status": "ready",
  "lens": "meta",
  "answerModelId": "llama3.1:8b",
  "runtimeVersion": "0.40.13",
  "modelAvailability": "CHECKED_ON_REQUEST",
  "dispatchEnabled": false,
  "productionDispatchEnabled": false,
  "metaApiEnabled": false
}
```

Example validation-error response:

```json
{"status":"error","code":"ENGINE_SELECTED_FILES_REQUIRED","dispatchEnabled":false}
```

## Progress stream

With `stream:true`, the response is `text/event-stream`. Listen for:

- `progress`: fixed stage name and request ID; stages include `screening`, `tokenizing`, `planning`, `running_code`, `retrying`, `checking_results`, `writing_findings`, `verifying`, `escalation_proposed`, `complete` and `blocked`.
- `result`: the final result object.
- `error`: a fixed error code, without an exception dump, provider credential or original task text.

With `stream:false` or omitted, receive ordinary JSON after completion. The client should preserve its request ID on a connection retry and show a held result with its reason instead of silently treating it as an answer.

## Read endpoints

| Endpoint | Response |
|---|---|
| `GET /health` | Local readiness and selected model information; `dispatchEnabled`, `productionDispatchEnabled` and `metaApiEnabled` are always false. |
| `GET /history` | Metadata-only task history: IDs, routes, outcome codes, token counters, cost estimates and latency; no raw prompts, private file rows or outputs. |
| `GET /savings` | Observed local processing and cloud accounting, with estimates and pending labels. Blocks, wrong answers and ungraded local answers do not earn headline savings. |

Savings export target: `C:\PROJECTS\Handoff_App\data\savings.json`, with `example:false`. Follow its evidence/status fields. Actual provider invoices remain unknown unless supplied by the provider; usage-times-configured-price figures are estimates. Local hardware/electricity costs are not included unless separately measured.

## Failure and privacy boundaries

401 means local authorization is missing/invalid;403 means Host/Origin denied;404 unknown endpoint;409 changed payload under an existing request ID;413 request too large;415 non-JSON POST;400 invalid or failed local task. Successful HTTP delivery does not imply the task was accepted: inspect its route/status and layer reasons.

SQL runs in a restricted local capability subprocess, not an arbitrary Python shell or an OS container. A default-deny SQLite authorizer permits bounded SELECTs over imported tables only; writes, attached databases, extensions, recursive queries and unapproved functions are denied. Time/memory/result caps and no exposed network/process APIs are additional controls. Numeric grounding checks number provenance, not all semantic associations; reference evaluation remains necessary.

Cloud proposals may include only provenance-verified anonymized aggregates. Private-column-derived results are excluded, groups of5 or fewer are suppressed, and a fresh unchanged Guard/PII/rewrite check is still required. Row data, vault maps, receipts and Guard internals never become cloud context. Every eventual evaluation send receives a payload hash and audit receipt. A safe proposal can still remain deferred. No app request can arm a provider permit or switch production on.

Synthetic tests, finite samples and detection/tokenization do not constitute a compliance claim. Context can identify people; small models can miss details; tokenization protects only values detected and registered locally.
