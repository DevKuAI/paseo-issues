import { type PluginAgentCommandContext, type PluginClientContext, type PluginComposerPillItemProps, type PluginScreenProps, type PluginSidebarItemProps, useAgent, useRpc } from "@getpaseo/plugin/client";
import { ComposerPill, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { messages, useWords } from "./client/messages";
import { SettingsScreen } from "./client/settings-screen";
import { TicketsScreen } from "./client/tickets-screen";
import { TICKET_LABEL, countMine } from "./shared/contracts";

const COUNT_MS = 60_000;

/** The sidebar row, with how many tickets wait for the user. A failed count shows none; the screen says why. */
function TicketsItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const read = useRpc(countMine);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      read({}).then(
        (result) => active && setCount(result.count),
        () => active && setCount(null),
      );
    void load();
    const timer = setInterval(load, COUNT_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [read]);
  return (
    <SidebarRow
      icon="Ticket"
      active={currentScreen?.screenId === "tickets"}
      trailing={count ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 }}>{count}</Text> : undefined}
      onPress={() => openScreen({ screenId: "tickets" })}
    />
  );
}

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
  const Tickets = (props: PluginScreenProps) => <TicketsScreen {...props} openSettings={openSettings} />;
  const fromSession = ({ agent, openScreen }: Pick<PluginAgentCommandContext, "agent" | "openScreen">) => openScreen({ screenId: "tickets", params: { draftFrom: agent.id } });
  const removers = [
    client.addCommandCenterItem({ id: "from-session", title: messages.message("create.fromSession"), icon: "Ticket", keywords: ["ticket", "issue", "工单"], context: "agent", onSelect: fromSession }),
    client.addSlashCommand({ name: "ticket", description: messages.message("create.fromSession"), argumentHint: "", context: "agent", onSubmit: fromSession }),
    client.addScreen({ id: "tickets", title: messages.message("tickets"), Component: Tickets }),
    client.addSidebarHeaderItem({ id: "tickets", title: messages.message("tickets"), Component: TicketsItem }),
    client.addComposerPillItem({ id: "ticket", title: messages.message("tickets"), Component: TicketPill }),
    client.addSettingsScreen({ id: "settings", title: messages.message("tickets"), icon: "Ticket", Component: SettingsScreen }),
  ];
  return () => removers.forEach((remove) => remove());
}
