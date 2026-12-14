# Client CRM

A small customer relationship manager: track contacts and deals, move them through a sales pipeline, and log calls, emails, meetings and notes. The browser sends every change to a Node.js server, which saves it in a SQLite database.

**Try it:** https://jamesclark007.github.io/client-crm/

The link above is a static copy on GitHub Pages. There's no server behind it, so it runs in **demo mode**: what you add is saved only in your own browser. To use the real server and database, [run it locally](#run-it-locally) (it takes a minute).

## Features

- Add, edit and delete contacts: name, company, email, phone, stage, deal value and notes
- Pipeline summary: open pipeline value, amount won and win rate, plus a bar for each stage (click one to filter)
- Activity log for each contact (calls, emails, meetings, notes) and a "last touch" column
- Search, sort by any column, undo after a delete
- Clear save status in the header, and checks on every field, done the same way in the browser and on the server
- Light and dark themes; works on phones
- Seven made-up sample contacts on first run, removable with one click

## How it works

```mermaid
flowchart LR
  UI["Browser UI<br/>index.html · styles.css · app.js"] --> Store["store.js<br/>data layer"]
  Store -- "fetch() + JSON over HTTP" --> API["server.js<br/>Node.js REST API"]
  API -- "SQL" --> DB[("SQLite<br/>data/crm.db")]
  Store -. "no server found" .-> Local[("Browser localStorage<br/>demo mode")]
```

1. `app.js` draws the page and handles clicks and forms. It never touches the database directly; it calls `store.js`.
2. `store.js` checks for a server at `/api/health`. If one answers, it sends requests such as `POST /api/contacts` with a JSON body. If none answers (GitHub Pages), it switches to demo mode and saves in the browser.
3. `server.js` checks each request, runs SQL against `data/crm.db`, and returns JSON. It also serves the files in `public/`.
4. `validate.js` holds the field rules (required name, valid email, allowed stages and so on). The browser and the server both use it, so they always agree.

## Tech stack

| Part | Language / tool |
| --- | --- |
| Page structure | HTML5 |
| Styling | CSS3 (custom properties, grid, `light-dark()` for themes) |
| UI and data layer | JavaScript (ES modules, `fetch`, `localStorage`) |
| Server and REST API | JavaScript on Node.js 22.13+ (`node:http`) |
| Database | SQLite through Node's built-in `node:sqlite`; schema in `db/schema.sql` |
| Tests | Node's built-in test runner (`node:test`) |
| CI and hosting | GitHub Actions (YAML), GitHub Pages; optional Render blueprint |

No npm packages are needed. There is nothing to install apart from Node.js.

## Run it locally

You need [Node.js](https://nodejs.org) 22.13 or newer (`node --version`).

```bash
git clone https://github.com/JamesClark007/client-crm.git
cd client-crm
npm start
```

Open http://localhost:3000. The header shows **SQLite server**, and your data is saved in `data/crm.db`.

Settings (environment variables):

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DB_PATH` | `data/crm.db` | Where the SQLite file lives |
| `SEED` | `true` | Set to `false` to start with an empty database |
| `CORS_ORIGIN` | empty | Lets a page on another address use the API, e.g. `https://jamesclark007.github.io` |

Run the tests with `npm test`.

## REST API

All bodies are JSON. Errors come back as `{ "error": "message" }` with a 4xx status.

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/health` | `{ ok: true, mode: "server", database: "sqlite" }` |
| `GET` | `/api/contacts` | List all contacts |
| `POST` | `/api/contacts` | Create a contact (`name` required) → `201` |
| `GET` | `/api/contacts/:id` | One contact |
| `PATCH` | `/api/contacts/:id` | Change some fields |
| `DELETE` | `/api/contacts/:id` | Delete a contact and its activity → `204` |
| `GET` | `/api/contacts/:id/activities` | That contact's activity, newest first |
| `POST` | `/api/contacts/:id/activities` | Log `{ kind: "Call" \| "Email" \| "Meeting" \| "Note", text }` → `201` |
| `DELETE` | `/api/activities/:id` | Remove one activity entry → `204` |
| `DELETE` | `/api/samples` | Remove the sample contacts |

Example:

```bash
curl -X POST http://localhost:3000/api/contacts \
  -H "Content-Type: application/json" \
  -d '{"name":"Dana Lee","company":"Lee Bakery","stage":"Qualified","value":2500}'
```

## Host the server

GitHub Pages can only host files, not run `server.js`. To give testers a link that uses one shared database, deploy the server to a Node.js host. This repo includes a blueprint for [Render](https://render.com):

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/JamesClark007/client-crm)

Notes:

- You need a Render account. The free plan works, but its disk is temporary, so the database resets when the service restarts or redeploys. For data that lasts, add a persistent disk (paid) and set `DB_PATH` to a file on it, or switch to a hosted database.
- To point the GitHub Pages page at that server, set `window.CRM_API_URL` in `public/config.js` to the server's address, and set `CORS_ORIGIN=https://jamesclark007.github.io` on the server.

## Project layout

```
client-crm/
├── server.js              Node.js server: REST API + static files
├── db/schema.sql          SQLite tables: contacts, activities, meta
├── public/                Everything the browser loads (published to GitHub Pages)
│   ├── index.html         Page structure
│   ├── styles.css         Look and layout, light and dark
│   ├── app.js             UI: list, pipeline, edit panel, activity log
│   ├── store.js           Data layer: server API or browser demo store
│   ├── validate.js        Field rules shared with the server
│   ├── sample-data.js     The made-up sample contacts
│   └── config.js          Optional address of a deployed server
├── test/api.test.js       API tests (npm test)
├── render.yaml            Render deploy blueprint
└── .github/workflows/     Tests on every push; publish public/ to GitHub Pages
```
