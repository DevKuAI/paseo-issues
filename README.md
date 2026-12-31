# Issues for Paseo

A [Paseo](https://paseo.sh) plugin for a team's ticket server. See your tickets in Paseo, start an agent on one, and get the result back for review.

## 中文快速上手

1. **准备**：Paseo 0.22.4 或更高，daemon 所在电脑装有 Git 2.38 或更高。请管理员在工单系统里建好你的账号、把你加进项目，并告诉你服务地址。
2. **安装**：先在 Paseo 的「设置 → 插件」里启用插件，再执行 `paseo plugin install github:DevKuAI/paseo-issues`。插件能读写这台电脑上的文件，请先确认你信任它。
3. **登录**：打开侧边栏的「匠心智远工单系统」，填写服务地址，点「登录授权」，把显示的代码填到打开的授权页。
4. **匹配项目**：插件按 Git 地址自动找到 Paseo 里的项目。没找到的，在插件设置的「项目」里选目录，或让 AI 下载。
5. **处理工单**：领取「待处理」的工单，点「交给 AI 处理」；AI 提交后由你验收、合并、上线。

完整的工作流、各状态的含义，以及 AI 能做和不能做的事，见 [中文说明](OVERVIEW.zh-CN.md)。插件设置里的「功能与入口」也有简要说明。

## What it needs

- Paseo 0.22.4 or later, and Git 2.38 or later on the daemon's machine.
- A ticket server with the API below, and an account on it.

## Install

```sh
paseo plugin install github:DevKuAI/paseo-issues
```

Then open Tickets in the sidebar, enter the address of your ticket server, choose Sign in, and type the code you see into the page that opens. [OVERVIEW.md](OVERVIEW.md) describes the workflow from report to release, and what agents can and cannot do.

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
| `POST /files`, a form with `file` | `{id, name, type, size}`; the ids go with what is submitted next. 404 on a server without files |
| `GET /files/{id}` | its bytes |
| `POST /tickets` `{project, type, priority, title, content, confirmation, files?}` | the new ticket; `confirmation` is `{by, at, evidence}` or null |
| `POST /tickets/{id}/confirmation` `{confirmation: {by, at, evidence, version}, title, content}` | the ticket, with the text the client agreed to |
| `POST /tickets/{id}` `{type?, priority?}` | the ticket, with what was given changed |
| `POST /tickets/{id}/status` `{status, note, public, files?}` | the ticket |
| `POST /tickets/{id}/assignee` `{user_id, note, branch?}` | the ticket; `user_id` null gives it back, `branch` says where the work so far was pushed |
| `POST /tickets/{id}/comments` `{body, public, files?}`; the body may be empty with files | the ticket |

The statuses are `triage`, `ready`, `working`, `needs_info`, `review`, `accepted` (accepted, not live yet), `done` and `rejected`. In a project with `needs_confirmation`, a `feature` without a `confirmation` cannot be made or started. A project's `category` is `client` or `own`, for sorting only. A ticket's `files` are those it was submitted with, and each of its `events` has its own; a server may leave both out. A ticket's `worked_minutes` is its time in `working` up to now.

A refusal has a 4xx status and a `message`, which the plugin shows as it is; for 401 it says that the token is not accepted. The server must refuse `working` when someone else took the ticket first.
