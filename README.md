# Issues for Paseo

A [Paseo](https://paseo.sh) plugin for a team's ticket server. See your tickets in Paseo, start an agent on one, and get the result back for review.

中文说明见 [OVERVIEW.zh-CN.md](OVERVIEW.zh-CN.md)。

## What it needs

- Paseo 0.22.4 or later, and Git 2.38 or later on the daemon's machine.
- A ticket server with the API below, and a personal token for it.

## Install

```sh
paseo plugin install github:DevKuAI/paseo-issues
```

## Develop

```sh
npm install
npm run typecheck
npm test
paseo plugin install "$PWD"          # runs from this folder
paseo plugin reload paseo-issues     # after a change
```

`shared/` holds the contracts between the app and the daemon, `server/` runs on the daemon, `client/` in the app. Texts are in `client/locales/`; both languages need every key.

## API of the ticket server

Requests go to `<server address>/api/v1` with `Authorization: Bearer <token>`. Fields are defined in `shared/contracts.ts`.

| Request | Answer |
| --- | --- |
| `GET /me` | `{id, name, role}`; `role` is `admin` or `member` |
| `GET /projects` | `{data: [project]}`, each with its `members` as `{id, name}` |
| `POST /devices` `{name}` | `{secret, code, path}`, without a token: the user types the code into the page at `path` |
| `POST /devices/token` `{secret}` | `{token}`, null until they did; 410 when it ran out |
| `GET /setup` | `{projects, people}`, for an admin |
| `POST /projects` `{key, project}`, `POST /projects/{key}` `{seen, project}` | the project, for an admin; 409 when it is no longer as `seen` |
| `GET /tickets?status=a,b&assignee=me&per_page=100&order=desc&cursor=` | `{data: [ticket], next_cursor}` |
| `GET /tickets/{id}` | a ticket with its `events` |
| `POST /tickets` `{project, type, priority, title, content, confirmation}` | the new ticket; `confirmation` is `{by, at, evidence}` or null |
| `POST /tickets/{id}/confirmation` `{confirmation: {by, at, evidence, version}, title, content}` | the ticket, with the text the client agreed to |
| `POST /tickets/{id}/status` `{status, note, public}` | the ticket |
| `POST /tickets/{id}/assignee` `{user_id, note, branch?}` | the ticket; `user_id` null gives it back, `branch` says where the work so far was pushed |
| `POST /tickets/{id}/comments` `{body, public}` | the ticket |

The statuses are `triage`, `ready`, `working`, `needs_info`, `review`, `accepted` (accepted, not live yet), `done` and `rejected`. In a project with `needs_confirmation`, a `feature` without a `confirmation` cannot be made or started. A ticket's `worked_minutes` is its time in `working` up to now.

A refusal has a 4xx status and a `message`, which the plugin shows as it is; for 401 it says that the token is not accepted. The server must refuse `working` when someone else took the ticket first.
