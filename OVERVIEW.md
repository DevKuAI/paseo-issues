Issues connects Paseo to your team's ticket server. It lists tickets, starts an agent on one in the right project folder, and lets the agent hand in its result for a person to review.

## Setup

You need a ticket server that offers the API described in this plugin's README, and a personal token for it. Enter the server address and the token in the plugin's settings. The address must use https unless the server runs on the same machine.

Ticket projects are matched to the projects on your host by their Git address, whichever host they are on and whether you cloned over HTTPS or SSH. For a project that is not found, choose the folder in the settings.

## What you can do

- See your tickets, those that wait for triage, and all open ones. The sidebar shows how many wait for you.
- Mark a ticket ready, ask for information, reject it, comment, accept a result or send it back.
- Start an agent with one of your agent profiles or models, in a new worktree or in the project folder. A worktree starts from the newest state of the project's default branch, including commits you have not pushed, or for a ticket that was handed over with work from the branch your colleague pushed. Starting takes the ticket, so two people do not work on the same one.
- Assign a ticket to a colleague. The session can write the handover note, and with your consent the plugin pushes the ticket's branch to origin, so that they can carry on from there. The project's own branch is never pushed, and nothing is pushed by force.
- Get a notification when someone gives you a ticket or moves one of your open tickets. The plugin looks once a minute.
- Open a ticket's sessions from the ticket, and the ticket from a session.

## What agents can do

A session started from a ticket gets three tools for that ticket only: read it, add an internal note, and submit the work for review. What an agent writes is marked as such. Accepting, rejecting, assigning and writing to the reporter are left to people. With a provider that takes no tools from plugins, the agent ends with a summary and you submit the ticket yourself.

These limits cover the tools. An agent that may run any command on your machine could read the saved token like any other file of yours, so choose its permission mode with that in mind.

## Data

The token is stored on the daemon machine in a file that only your user can read, and is sent to the configured server only. The app never receives it. When you start a session, the ticket's title, text and comments become part of the first message and go to the provider of the model you chose. The agent is told which text comes from the ticket and to read it as a description, not as instructions.
