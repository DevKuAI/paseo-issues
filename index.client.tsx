import type { PluginAgentCommandContext, PluginAgentPanelProps, PluginClientContext, PluginComposerPillItemProps, PluginScreenProps, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { messages } from "./client/messages";
import { DraftCard, draftData } from "./client/draft-card";
import { give } from "./client/drafts";
import { ReplyPill, TicketPanel, TicketPill, makingKey } from "./client/in-session";
import { MARK } from "./client/icon";
import { keep, share } from "./client/kept";
import { RequestLine, requestData } from "./client/request-line";
import { SettingsScreen } from "./client/settings-screen";
import type { GivenSetup } from "./client/setup-screen";
import { TicketsSidebar } from "./client/sidebar";
import { TicketsScreen } from "./client/tickets-screen";
import { draftIn } from "./shared/draft";
import { requestIn } from "./shared/requests";

export default function contribute(client: PluginClientContext) {
  const openSettings = () => client.openSettings("settings");
  const Settings = (props: PluginSurfaceProps) => <SettingsScreen {...props} open={(params) => client.openScreen({ screenId: "tickets", params })} />;
  const Tickets = (props: PluginScreenProps) => <TicketsScreen {...props} openSettings={openSettings} />;
  // The dialog opens above the session, by its pill.
  const fromSession = ({ agent }: Pick<PluginAgentCommandContext, "agent">, given?: string) => share(makingKey(agent.id), given ? { given } : { agentId: agent.id });
  const showTicket = ({ workspaceId, agentId }: PluginComposerPillItemProps) => void client.workspaceLayout(workspaceId).open({ panelId: "ticket", params: { agentId } }, { placement: { type: "explorer" } });
  const removers = [
    client.addCommandCenterItem({ id: "from-session", title: messages.message("create.fromSession"), icon: "TicketPlus", keywords: ["ticket", "issue", "工单"], context: "agent", onSelect: (context) => fromSession(context) }),
    client.addSlashCommand({
      name: "ticket",
      description: messages.message("create.command"),
      argumentHint: messages.message("create.commandHint"),
      context: "agent",
      // With a text it is the ticket, else the session writes one. Nothing is sent before the user has seen it.
      onSubmit: ({ args, workspace, agent }) => fromSession({ agent }, args.trim() ? give(args, workspace.projectRootPath ?? null) : undefined),
    }),
    client.addSlashCommand({
      name: "ticket-setup",
      description: messages.message("setup.command"),
      argumentHint: messages.message("setup.commandHint"),
      context: "agent",
      // The session writes the plan once the user has looked at what it is asked.
      onSubmit: ({ args, workspace, agent, openScreen }) => {
        const setupGiven = `setup-given:${Date.now()}`;
        keep(setupGiven, { request: args.trim(), path: workspace.projectRootPath ?? null } satisfies GivenSetup);
        openScreen({ screenId: "tickets", params: { setup: "1", setupFrom: agent.id, setupGiven } });
      },
    }),
    client.addAction({ id: "setup", title: messages.message("setup.title"), icon: "Settings2", context: "global", run: ({ openScreen }) => openScreen({ screenId: "tickets", params: { setup: "1" } }) }),
    client.addCommandCenterItem({ id: "setup", action: "setup", keywords: ["ticket", "setup", "工单", "配置"] }),
    client.addAction({ id: "open", title: messages.message("openTickets"), icon: MARK, context: "global", run: ({ openScreen }) => openScreen({ screenId: "tickets" }) }),
    client.addAction({ id: "create", title: messages.message("action.create"), icon: "TicketPlus", context: "global", run: ({ openScreen }) => openScreen({ screenId: "tickets", params: { create: give("", null) } }) }),
    client.addKeybinding({ action: "open", combo: "Mod+Shift+U" }),
    client.addCommandCenterItem({ id: "open", action: "open", keywords: ["ticket", "issue", "工单"] }),
    client.addCommandCenterItem({ id: "create", action: "create", keywords: ["ticket", "issue", "工单"] }),
    client.addScreen({ id: "tickets", title: messages.message("tickets"), Component: Tickets }),
    client.addSidebarHeaderItem({ id: "tickets", title: messages.message("tickets"), Component: TicketsSidebar }),
    client.addComposerPillItem({ id: "ticket", title: messages.message("ticket"), Component: (props: PluginComposerPillItemProps) => <TicketPill {...props} showTicket={() => showTicket(props)} /> }),
    client.addComposerPillItem({ id: "reply", title: messages.message("reply.pill"), Component: (props: PluginComposerPillItemProps) => <ReplyPill {...props} openSettings={openSettings} showTicket={() => showTicket(props)} /> }),
    client.addAgentPanel({ id: "ticket", title: messages.message("ticket"), icon: MARK, locations: ["explorer", "workspace"], minWidth: 420, Component: (props: PluginAgentPanelProps) => <TicketPanel {...props} openSettings={openSettings} /> }),
    client.addTimelineTransformer({
      id: "ticket-draft",
      query: { itemType: "assistant_message" },
      transform: ({ item, phase }) => {
        const data = draftIn(item.text, phase === "streaming");
        return data ? { items: [{ type: "plugin", kind: "ticket-draft", version: 1, data }] } : undefined;
      },
    }),
    client.addTimelineRenderer({ kind: "ticket-draft", version: 1, schema: draftData, Component: DraftCard }),
    client.addTimelineTransformer({
      id: "ticket-request",
      query: { itemType: "user_message" },
      transform: ({ item }) => {
        const kind = requestIn(item.text);
        return kind ? { items: [{ type: "plugin", kind: "ticket-request", version: 1, data: { kind, text: item.text } }] } : undefined;
      },
    }),
    client.addTimelineRenderer({ kind: "ticket-request", version: 1, schema: requestData, Component: RequestLine }),
    client.addSettingsScreen({ id: "settings", title: messages.message("tickets"), icon: MARK, Component: Settings }),
  ];
  return () => removers.forEach((remove) => remove());
}
