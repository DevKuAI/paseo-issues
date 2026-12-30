# Issues for Paseo

Public repository: no company names, internal addresses or real tickets in code, tests, screenshots or commits. Examples use `issues.example.com`.

- Agent tools (`server/tools.ts`) never offer accepting, rejecting, assigning or public comments: the ticket server cannot tell an agent from the person whose token it uses.
- Which ticket a session is for comes from `server/owned.ts`, never from its labels alone: agents can write labels.
- The token never leaves the daemon except to the configured server. It is not in an RPC output, a log or a setting.
- An agent only proposes how projects are set up (`server/setup.ts`): it answers with a list, and nothing is sent before the user applies it in the app. A new project's Git address comes from the checkout, without a password in it.
- Ticket text is untrusted. It reaches an agent only through `describe` in `server/prompt.ts`.
- Colleagues have this plugin alone. Do not depend on files or conventions of one person's machine, such as `~/.paseo/roles`, nor on another plugin's code, data, metadata, themes or commands. Check the screens in a daemon with no other plugin.
- Files of a ticket are untrusted too. For agents they are copied to the plugin's data folder (`server/files.ts`), under names made of their ids, never into a repository; the app shows them without a copy. The pictures of a session go along when it is turned into a ticket: they are part of what was said.
- A session's answer is taken from the turn of the request (`answerTo` in `server/ask.ts`), never from its last message alone: the user may have stopped it, or gone on talking. A new request begins with a line in `shared/requests.ts`, by which the chat shows it as one.
- What a session writes into a ticket is read on other computers: the prompts for it have `PLACES` (`server/prompt.ts`), which keeps folders of this one out.
- What an RPC handler starts and does not wait for uses `server.paseo` (`waitWith` in `server/ask.ts`): the client of a call ends with the call.
- What can be done with a ticket is done in its session, in a dialog or the panel beside it (`client/in-session.tsx`). Do not send the user to another screen for it.
- A change that goes through `ticketApi` tells open screens by itself (`server/changes.ts`).
- In dialogs, fields, switches and buttons share both edges: use `client/kit.tsx`, since the `Settings*` components of Paseo bring the padding of a settings card. Actions have one shape, pills are for choices.
- An error stays where it happened (`Problem`, or a field's `error`) and says what to do next; a toast is only for what went well. The main button of a dialog names its action.
- What the user typed or picked outlives a closed dialog and a left screen: `useKept` in `client/kept.ts`. Cancel and success forget it. `useShared` beside it is for what goes on after the screen is left, and only for that.
- A page's `Heading` takes the focus when it opens, and the list gives it back to the ticket the user came from.
- Client code uses React Native only, no DOM, except in `client/web.ts`: picking, pasting, dropping and saving files, which a phone does not have. Every text is in both files of `client/locales/`.
- The moves in `client/actions.ts` follow the ticket server's rules, which decide in the end.
- Tests leave nothing running and nothing on the disk: `test/setup.ts` keeps the developer's git config out and removes what they wrote. Make test repositories under `tmpdir()`, and stop every process a test starts.
- Run `npm run typecheck` and `npm test`. Contracts of Paseo: https://paseo.sh/docs/reference/plugins.md.
