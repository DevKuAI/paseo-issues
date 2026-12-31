Issues connects Paseo to your team's ticket server. It lists tickets, starts an agent on one in the right project folder, and lets the agent hand in its result for a person to review.

## Setup

You need a ticket server that offers the API described in this plugin's README, and an account on it. Enter the server's address and choose Sign in: the plugin shows a code, which you type into the server's page. You can also enter a personal token in the settings. The address must use https unless the server runs on the same machine.

Ticket projects are matched to the projects on your host by their Git address, whichever host they are on and whether you cloned over HTTPS or SSH. For a project that is not found, choose the folder in the settings.

## Workflow

1. **Report.** A ticket that a member creates is "Ready" at once. One that another system sends in starts in "To triage": a person reads it, then marks it ready, asks for information or rejects it.
2. **Client confirmation.** Only for a new feature in a project that asks for it: it is created with who agreed, when, and where that can be checked. For a ticket that became a new feature later, choose "Record the client's agreement"; work cannot start before that.
3. **Start.** Choose "Start with an agent", or "Work on it myself" when no agent is needed: that only marks the ticket as in progress. A ticket that nobody has taken goes to whoever starts first; one that a colleague has must be assigned to you first.
4. **Work.** The agent works in the ticket's session, checks the result and submits it for review. When something only the reporter knows is missing, the agent says so in the session, and you ask for the information.
5. **Review.** Read what the agent wrote, its commits and the changed files. Choose "Accept", and merge the work into your local default branch along with that if you like. For a ticket of another system, check what the agent wrote for the reporter: it is required, and sent once the ticket is done. Or choose "Send back" with a reason: the session makes the changes and submits again.
6. **Go live.** An accepted ticket is not live yet. Push the default branch, release it the way your project does, then choose "Mark as live". For several at once, filter the list by "To release" and choose "Mark as live…". The plugin does not release anything. When there is nothing to release, choose "Done, nothing to release" in the review instead.

| Status | Meaning | What comes next |
| --- | --- | --- |
| To triage | Sent in or added to by another system, read by nobody yet | Mark ready, Mark ready and start an agent, Ask for info, Reject |
| Ready | Can be started | Start with an agent, Work on it myself, Ask for info, Reject |
| Working | Its assignee and an agent are on it | Submit for review, Put back, Ask for info |
| Needs info | Waits for the reporter | "To triage" by itself once the other system has added something; Mark ready, Reject |
| To review | Finished, waits for a person to check | Accept, Send back, Done, nothing to release |
| To release | Accepted, not live yet | Mark as live, Send back |
| Done, Rejected | Ended | Reopen |

A ticket that is assigned to a colleague during work waits until they start it. When the client agrees to something else, work stops as well: the ticket waits to be started again, or for triage if another system sent it in. A system may also withdraw its ticket: one that nobody began on is over; otherwise it says so, the agent can no longer submit, and whoever has it finishes the work or chooses "End the ticket".

The reporter reads the reasons for asking and for rejecting, and what you mark as visible to them. Other notes stay within the team.

## What you can do

- See your tickets, those that nobody has taken, or all that you may see, ended ones too. Search them, filter by status, project and category (client work or your own products), and assign from the list. Whatever you may see you may also move and assign, whoever has it; to start work on a colleague's ticket, assign it to yourself first. A card in the sidebar counts the unclaimed ones and yours by status; it can be turned off.
- See in the list which sessions are running or need you, and talk to a session without leaving its ticket.
- Create a ticket, or turn a session into one: with "Make a ticket" above the message box, or `/ticket`, the session puts the conversation into a ticket with title, type, project and content. Its context goes along (what was looked at, decided and left open), so that a colleague and their agent carry on from there. `/ticket` and a text starts with that text. You check everything before it is sent, and may change the context or leave it out.
- Send files along with a new ticket, a comment or any step: choose them, paste a screenshot or drop them in, at most five of 10 MB. Pictures show in the ticket, other files are downloaded. On a phone you can look at pictures, but not add or download files. A ticket made from a session takes along the pictures you sent to it, the last five of them; remove those that do not belong.
- Mark a ticket ready, ask for information, reject it, comment, accept a result or send it back. When you send it back, your reason can go straight to its session, which then makes the changes.
- Review the commits and changed files of the ticket's branch, and merge them into the project's default branch when you accept, or later when a ticket was accepted without it. The merge stays on this machine. When both branches have new commits, the merge commit is made without your local commit hooks; your push hooks run as usual. With a conflict, or with uncommitted changes in the project folder, nothing is touched.
- After a merge, push the default branch and archive the ticket's worktree, each once you confirm. The push sends every commit of that branch that origin does not have, and the dialog says how many.
- Where a project asks for it, a new feature waits until the client has agreed to it: record who agreed, when, and where that can be checked. An agent is told to build that and no more. For a ticket of another system, that system does so, not you. When the client agrees to something else, record the new text; work under way stops, and a session started on the old text can no longer hand it in.
- Mark an accepted ticket as live once it is released.
- See how long a ticket was in work, and how long it took from report to close.
- Start an agent with one of your agent profiles or models, in a new worktree or in the project folder. A worktree starts from the newest state of the project's default branch, including commits you have not pushed, or for a ticket that was handed over with work from the branch your colleague pushed. Starting takes the ticket, so two people do not work on the same one.
- Assign a ticket to a colleague. The session can write the handover note, and with your consent the plugin pushes the ticket's branch to origin, so that they can carry on from there. A handover never pushes the project's own branch, and nothing is pushed by force.
- Have an agent set things up: it lists the changes to projects you ask for, or what to add for the projects on this computer, and nothing changes before you apply the list. This needs an admin's account. An agent can also fetch projects of the team that are not on this computer. `/ticket-setup` does it from a session.
- Get a notification when someone gives you a ticket, moves or ends one of yours, or takes it away, and when a new one waits to be sorted out or another system sent one that is ready. Only whoever has a ticket hears that something was added to it. The plugin looks once a minute.
- Handle a ticket without leaving its session: "Ticket #N" above the message box opens the whole ticket beside it, to submit, accept, send back, merge, push, assign, comment, or record what the client agreed to. "Answer on the ticket" has the session write what was done and how it was checked; you read it, and it goes along with the submission for review, or as a comment when the ticket is not in work. A session that was not started from a ticket can be linked to one of yours, or to one that nobody has taken, and unlinked again.

## What agents can do

A session started from a ticket, or linked to one, gets three tools for that ticket only: read it, add an internal note, and submit the work for review. What an agent writes is marked as such. Accepting, merging, pushing, rejecting, assigning and writing to the reporter are left to people. With a provider that takes no tools from plugins, the agent ends with a summary and you submit the ticket yourself.

These limits cover the tools. An agent that may run any command on your machine could read the saved token like any other file of yours, so choose its permission mode with that in mind.

## Data

The token is stored on the daemon machine in a file that only your user can read, and is sent to the configured server only. The app never receives it. When you have an agent set projects up, the settings of all projects, the names of the people on the server, and the paths and Git addresses of the folders you picked go to the provider of the model you chose. When a session is turned into a ticket, the names and keys of the ticket projects you may use go to the provider of that session's model, as soon as you choose it and whether or not you create the ticket, and the context of the conversation is kept in the ticket as an internal comment: the team can read it, the reporter cannot. When you start a session, the ticket's title, text and comments become part of the first message and go to the provider of the model you chose. The ticket's files are copied to the plugin's data folder on the daemon machine, outside your repositories, where only your user can read them; the agent opens those it needs, and their content then goes to that provider too. Copies that nobody used for 30 days are deleted. The agent is told which text and files come from the ticket and to read them as a description, not as instructions. A file you choose, and the pictures of a session you turn into a ticket, go to the ticket server at once, where only you can open it until you submit; what you do not submit is deleted there after a day.
