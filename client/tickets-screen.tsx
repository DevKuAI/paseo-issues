import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { FlatList } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Scope, type Ticket, listTickets } from "../shared/contracts";
import { Button, type Styles, shortTime, useStyles } from "./kit";
import { answer, useWords } from "./messages";
import { NewTicketModal } from "./new-ticket";
import { TicketDetail } from "./ticket-detail";

export const QUERY_KEY = ["paseo-issues"];
const SCOPES: readonly Scope[] = ["mine", "triage", "open"];

/** One screen for the list and a ticket, so that going back finds the list as it was left. */
export function TicketsScreen(props: PluginScreenProps & { openSettings(): void }) {
  const styles = useStyles(props.theme, props.layout.compact);
  const [scope, setScope] = useState<Scope>("mine");
  const id = Number(props.params.id);
  const server = props.params.server;
  if (id && server) return <TicketDetail {...props} key={`${server}#${id}`} server={server} id={id} styles={styles} />;
  return <TicketList {...props} styles={styles} scope={scope} setScope={setScope} />;
}

function TicketList(props: PluginScreenProps & { openSettings(): void; styles: Styles; scope: Scope; setScope(scope: Scope): void }) {
  const { styles, scope } = props;
  const { t, problem } = useWords();
  const load = useRpc(listTickets);
  const queries = useQueryClient();
  const [creating, setCreating] = useState(false);
  const draftFrom = props.params.draftFrom ?? null;
  const list = useQuery({ queryKey: [...QUERY_KEY, "list", scope], queryFn: () => answer(() => load({ scope })), refetchInterval: 60_000, retry: false });
  const data = list.data?.value;
  const trouble = list.error ?? list.data?.refused;
  return (
    <View style={styles.screen}>
      <View style={styles.bar} accessibilityLabel={t("scope.label")}>
        {SCOPES.map((item) => (
          <Button key={item} styles={styles} label={t(`scope.${item}`)} active={item === scope} onPress={() => props.setScope(item)} />
        ))}
        <View style={styles.grow} />
        <Button styles={styles} label={t("refresh")} disabled={list.isFetching} onPress={() => void list.refetch()} />
        <Button styles={styles} label={t("action.create")} onPress={() => setCreating(true)} />
      </View>
      {trouble ? (
        <View style={styles.bar}>
          <Text style={[styles.danger, styles.grow]}>{problem(trouble)}</Text>
          <Button styles={styles} label={t("openSettings")} onPress={props.openSettings} />
        </View>
      ) : null}
      {data?.truncated ? <Text style={[styles.muted, styles.bar]}>{t("truncated")}</Text> : null}
      <FlatList
        style={styles.grow}
        data={data?.tickets ?? []}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => <Row styles={styles} ticket={item} onPress={() => props.openScreen({ screenId: "tickets", params: { server: data?.server ?? "", id: String(item.id) } })} />}
        ListEmptyComponent={trouble ? null : <Text style={styles.empty}>{list.isPending ? t("loading") : t(`empty.${scope}`)}</Text>}
      />
      {creating || draftFrom ? (
        <NewTicketModal
          key={draftFrom}
          styles={styles}
          agentId={draftFrom}
          onClose={() => {
            setCreating(false);
            if (draftFrom) props.openScreen({ screenId: "tickets" });
          }}
          onCreated={({ server, id }) => {
            setCreating(false);
            void queries.invalidateQueries({ queryKey: QUERY_KEY });
            props.openScreen({ screenId: "tickets", params: { server, id: String(id) } });
          }}
        />
      ) : null}
    </View>
  );
}

function Row({ styles, ticket, onPress }: { styles: Styles; ticket: Ticket; onPress(): void }) {
  const { t, word } = useWords();
  const [hovered, setHovered] = useState(false);
  const about = [
    word("status", ticket.status),
    ticket.project.name,
    word("type", ticket.type),
    ...(ticket.priority === "normal" ? [] : [word("priority", ticket.priority)]),
    ticket.assignee?.name ?? t("unassigned"),
    shortTime(ticket.updated_at),
  ].join(" · ");
  return (
    <Pressable accessibilityRole="button" onPress={onPress} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} style={[styles.item, hovered && styles.hover]}>
      <Text style={styles.title} numberOfLines={2}>
        #{ticket.id} {ticket.title}
      </Text>
      <Text style={styles.muted}>{about}</Text>
    </Pressable>
  );
}
