# Caseboard 1.0.0

A local support inbox for a fictional scheduling service. Create a case, narrow the queue by requester, title, priority or status, then follow its history from intake to resolution. The first launch adds 18 synthetic cases.

![Caseboard showing the support queue and a case history](preview.png)

## Run locally

Use Node.js 24 or later with npm. The verified setup used Node 26.13.1 and npm 11.20.0. From the folder containing `package.json` run:

```sh
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:3070](http://127.0.0.1:3070). Stop with Ctrl+C. The server saves changes in `data/caseboard.sqlite` and reuses that database on restart.

For client development, keep `npm start` running and use `npm run dev` in another terminal. Open [http://127.0.0.1:5173](http://127.0.0.1:5173) for Vite's live updates. Restart the server after changing backend code. Rebuild before using the bundled UI on port 3070.

## Try a support request

1. Select **New case**. Enter “Booking link expired”, a fictional requester, **High** priority and a short description.
2. Open the current status menu in the detail pane. Move from **New** to **In progress**, then **Waiting** and **Resolved**. The activity list records each move. Select **In progress** to reopen.
3. Search the requester's name and choose **High**. The sidebar counts reflect search and priority across all statuses. Clear the search and select **All priorities** to browse six cases per page.
4. To see a conflict, open the same case in two tabs. Change its status in one, then use the old menu in the other. The second write returns HTTP 409. **Reload case** retrieves the latest state.

## Architecture

```text
React + Vite (client/)   →   HTTP /api/cases   →   Express (server/app.ts)
        ↕                                               ↕
            Zod schemas and transitions (shared/cases.ts)
                                                        ↓
                                          SQLite (server/store.ts)
                                             cases 1 ── * events
```

The shared schemas infer TypeScript types and validate runtime values. The server checks inputs, the client checks responses, and the store parses database records. Node runs erasable TypeScript directly. The strict compiler checks the whole project before Vite bundles the client.

The store uses a write transaction to compare the submitted version, check the transition, update the case and append its history. A failed insert rolls back the change. Read transactions keep the page and counts consistent. Results sort by last update, then ID, newest first.

## REST API

| Method and path | Behavior |
| --- | --- |
| `GET /api/cases` | Optional `q`, `priority`, `status`, `page` (1-based), `size` (1–50, default 6). Returns items, filtered total and counts by status. |
| `GET /api/cases/:id` | Returns the case with history in chronological order. |
| `POST /api/cases` | Accepts `title`, `requester`, `description` and `priority`. Returns the new case with status New and version 1. |
| `PATCH /api/cases/:id` | Accepts `status` and the current integer `version`. Returns the updated case with its incremented version. |

```sh
curl -G http://127.0.0.1:3070/api/cases --data-urlencode 'status=In progress' --data-urlencode 'size=2'
curl http://127.0.0.1:3070/api/cases/1
```

Errors carry a JSON `message`. HTTP 400 covers invalid input, 404 missing cases, 409 stale versions or disallowed moves, and 413 bodies over 16 KiB.

## Tests and a first edit

- `npm test` runs two unit tests and eight HTTP or storage integration tests using temporary databases and ephemeral loopback ports.
- `npm run typecheck` checks the strict TypeScript configuration.
- `npm run check` runs the tests, type check and production build in sequence.

To practice, allow a case to move from **Waiting** back to **New**. First update the expected transitions in `tests/workflow.test.ts` and run `npm test` to see the failure. Add `'New'` to the Waiting list in `shared/cases.ts`, run `npm run check`, restart the server and try the updated menu. Both the UI and API use that rule.

## Limits

This is a single-machine demo with no authentication or user roles. Search uses SQLite's built-in ASCII case folding for titles and requester names. Pagination reflects the current queue, so updates can move items between pages. Use fictional data only.
