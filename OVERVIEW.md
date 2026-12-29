Issues connects Paseo to your team's ticket server. It lists tickets, starts an agent on one in the right project folder, and lets the agent hand in its result for a person to review.

## Setup

You need a ticket server that offers the API described in this plugin's README, and an account on it. Enter the server's address and choose Sign in: the plugin shows a code, which you type into the server's page. You can also enter a personal token in the settings. The address must use https unless the server runs on the same machine.

Ticket projects are matched to the projects on your host by their Git address, whichever host they are on and whether you cloned over HTTPS or SSH. For a project that is not found, choose the folder in the settings.

## What you can do

- See your tickets, those that nobody has taken, or all that you may see, ended ones too. Search them, filter by status and project, and assign from the list. Whatever you may see you may also move and assign, whoever has it; to start work on a colleague's ticket, assign it to yourself first. A card in the sidebar counts the unclaimed ones and yours by status; it can be turned off.
- See in the list which sessions are running or need you, and talk to a session without leaving its ticket.
- Create a ticket, or type `/ticket` in a session to have the agent turn the conversation into one, or `/ticket` and a text to start with that. You check the text before it is sent.
- Mark a ticket ready, ask for information, reject it, comment, accept a result or send it back. When you send it back, your reason can go straight to its session, which then makes the changes.
- Review the commits and changed files of the ticket's branch, and merge them into the project's default branch when you accept, or later when a ticket was accepted without it. The merge stays on this machine. When both branches have new commits, the merge commit is made without your local commit hooks; your push hooks run as usual. With a conflict, or with uncommitted changes in the project folder, nothing is touched.
- After a merge, push the default branch and archive the ticket's worktree, each once you confirm. The push sends every commit of that branch that origin does not have, and the dialog says how many.
- Where a project asks for it, a new feature waits until the client has agreed to it: record who agreed, when, and where that can be checked. An agent is told to build that and no more. When the client agrees to something else, record the new text; work under way stops, and a session started on the old text can no longer hand it in.
- Mark an accepted ticket as live once it is released.
- See how long a ticket was in work, and how long it took from report to close.
- Start an agent with one of your agent profiles or models, in a new worktree or in the project folder. A worktree starts from the newest state of the project's default branch, including commits you have not pushed, or for a ticket that was handed over with work from the branch your colleague pushed. Starting takes the ticket, so two people do not work on the same one.
- Assign a ticket to a colleague. The session can write the handover note, and with your consent the plugin pushes the ticket's branch to origin, so that they can carry on from there. A handover never pushes the project's own branch, and nothing is pushed by force.
- Have an agent set things up: it lists the changes to projects you ask for, or what to add for the projects on this computer, and nothing changes before you apply the list. This needs an admin's account. An agent can also fetch projects of the team that are not on this computer. `/ticket-setup` does it from a session.
- Get a notification when someone gives you a ticket, moves or ends one of yours, or takes it away. The plugin looks once a minute.
- Open a ticket's sessions from the ticket, and the ticket from a session.

## What agents can do

A session started from a ticket gets three tools for that ticket only: read it, add an internal note, and submit the work for review. What an agent writes is marked as such. Accepting, merging, pushing, rejecting, assigning and writing to the reporter are left to people. With a provider that takes no tools from plugins, the agent ends with a summary and you submit the ticket yourself.

These limits cover the tools. An agent that may run any command on your machine could read the saved token like any other file of yours, so choose its permission mode with that in mind.

## Data

The token is stored on the daemon machine in a file that only your user can read, and is sent to the configured server only. The app never receives it. When you have an agent set projects up, the settings of all projects, the names of the people on the server, and the paths and Git addresses of the folders you picked go to the provider of the model you chose. When you start a session, the ticket's title, text and comments become part of the first message and go to the provider of the model you chose. The agent is told which text comes from the ticket and to read it as a description, not as instructions.
