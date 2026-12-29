import { type PluginAgentCommandContext, type PluginClientContext, type PluginComposerPillItemProps, type PluginScreenProps, type PluginSurfaceProps, useAgent } from "@getpaseo/plugin/client";
import { ComposerPill } from "@getpaseo/plugin/client/ui";
import { messages, useWords } from "./client/messages";
import { give } from "./client/drafts";
import { keep } from "./client/kept";
import { SettingsScreen } from "./client/settings-screen";
import type { GivenSetup } from "./client/setup-screen";
import { TicketsSidebar } from "./client/sidebar";
import { TicketsScreen } from "./client/tickets-screen";
import { TICKET_LABEL } from "./shared/contracts";

/** Leads from a session back to its ticket. */
function TicketPill({ agentId, openScreen }: PluginComposerPillItemProps) {
  const { t } = useWords();
  const label = useAgent(agentId, (agent) => agent.labels[TICKET_LABEL]);
  if (!label) return null;
  const at = label.lastIndexOf("#");
  const [server, id] = [label.slice(0, at), label.slice(at + 1)];
  return <ComposerPill icon="Ticket" label={t("ticketNumber", { id })} onPress={() => openScreen({ screenId: "tickets", params: { server, id } })} />;
}

export default function contribute(client: PluginClientContext) {
  const openSettings = () => client.openSettings("settings");
  const Settings = (props: PluginSurfaceProps) => <SettingsScreen {...props} open={(params) => client.openScreen({ screenId: "tickets", params })} />;
  const Tickets = (props: PluginScreenProps) => <TicketsScreen {...props} openSettings={openSettings} />;
  const fromSession = ({ agent, openScreen }: Pick<PluginAgentCommandContext, "agent" | "openScreen">) => openScreen({ screenId: "tickets", params: { draftFrom: agent.id } });
  const removers = [
    client.addCommandCenterItem({ id: "from-session", title: messages.message("create.fromSession"), icon: "Ticket", keywords: ["ticket", "issue", "工单"], context: "agent", onSelect: fromSession }),
    client.addSlashCommand({
      name: "ticket",
      description: messages.message("create.command"),
      argumentHint: messages.message("create.commandHint"),
      context: "agent",
      // With a text it is the ticket, else the session writes one. Nothing is sent before the user has seen it.
      onSubmit: ({ args, workspace, agent, openScreen }) =>
        args.trim() ? openScreen({ screenId: "tickets", params: { create: give(args, workspace.projectRootPath ?? null) } }) : fromSession({ agent, openScreen }),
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
    client.addAction({ id: "open", title: messages.message("openTickets"), icon: "Ticket", context: "global", run: ({ openScreen }) => openScreen({ screenId: "tickets" }) }),
    client.addAction({ id: "create", title: messages.message("action.create"), icon: "TicketPlus", context: "global", run: ({ openScreen }) => openScreen({ screenId: "tickets", params: { create: give("", null) } }) }),
    client.addKeybinding({ action: "open", combo: "Mod+Shift+U" }),
    client.addCommandCenterItem({ id: "open", action: "open", keywords: ["ticket", "issue", "工单"] }),
    client.addCommandCenterItem({ id: "create", action: "create", keywords: ["ticket", "issue", "工单"] }),
    client.addScreen({ id: "tickets", title: messages.message("tickets"), Component: Tickets }),
    client.addSidebarHeaderItem({ id: "tickets", title: messages.message("tickets"), Component: TicketsSidebar }),
    client.addComposerPillItem({ id: "ticket", title: messages.message("tickets"), Component: TicketPill }),
    client.addSettingsScreen({ id: "settings", title: messages.message("tickets"), icon: "Ticket", Component: Settings }),
  ];
  return () => removers.forEach((remove) => remove());
}
