import { type AgentRef, type PluginScreenProps, useAgent, useAgents, useRpc, useSubscription } from "@getpaseo/plugin/client";
import { FlatList, TextInput } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { CLOSED, OPEN, SCOPES, type Scope, type Status, TICKET_LABEL, type Ticket, inScope, listTickets, mayMove, watchTickets } from "../shared/contracts";
import { canStart } from "./actions";
import { AssignModal } from "./assign-modal";
import { Button, IconButton, Options, type Styles, Tabs, shortTime, useStacked, useStyles } from "./kit";
import { answer, useWords } from "./messages";
import { NewTicketModal, type Origin } from "./new-ticket";
import { TicketDetail } from "./ticket-detail";

export const QUERY_KEY = ["paseo-issues"];

const SCOPE_ICONS: Record<Scope, string> = { mine: "CircleUser", free: "Inbox", all: "Layers" };

type Filters = { scope: Scope; status: Status | null; project: string | null; search: string };
const NO_FILTERS: Filters = { scope: "mine", status: null, project: null, search: "" };
const ended = (status: Status | null) => CLOSED.find((item) => item === status) ?? null;

/** One screen for the list and a ticket, so that going back finds the list as it was left. */
export function TicketsScreen(props: PluginScreenProps & { openSettings(): void }) {
  const { params } = props;
  const { stacked, onLayout } = useStacked(props.layout.compact);
  const styles = useStyles(props.theme, stacked);
  const [filters, setFilters] = useState(NO_FILTERS);
  const queries = useQueryClient();
  useSubscription(watchTickets, {}, () => void queries.invalidateQueries({ queryKey: QUERY_KEY }));
  // The sidebar opens the list on one of its counts; `at` is another one for each press, which sets it again.
  const scope = SCOPES.find((item) => item === params.scope);
  const status = OPEN.find((item) => item === params.status) ?? null;
  useEffect(() => {
    if (scope) setFilters({ ...NO_FILTERS, scope, status });
  }, [scope, status, params.at]);

  const id = Number(params.id);
  const { server } = params;
  return (
    <View style={styles.screen} onLayout={onLayout}>
      {id && server ? (
        <TicketDetail {...props} key={`${server}#${id}`} server={server} id={id} styles={styles} />
      ) : (
        <TicketList {...props} styles={styles} stacked={stacked} filters={filters} setFilters={(change) => setFilters((now) => ({ ...now, ...change }))} />
      )}
    </View>
  );
}

function TicketList(props: PluginScreenProps & { openSettings(): void; styles: Styles; stacked: boolean; filters: Filters; setFilters(change: Partial<Filters>): void }) {
  const { styles, stacked, filters, setFilters, params } = props;
  const { t, word, problem } = useWords();
  const load = useRpc(listTickets);
  const queries = useQueryClient();
  const closed = ended(filters.status);
  const list = useQuery({ queryKey: [...QUERY_KEY, "list", closed], queryFn: () => answer(() => load({ closed })), placeholderData: keepPreviousData, refetchInterval: 60_000, retry: false });
  const data = list.data?.value;
  const trouble = list.error ?? list.data?.refused;
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<Ticket | null>(null);
  const origin: Origin | null = params.draftFrom ? { agentId: params.draftFrom } : params.create ? { given: params.create } : creating ? {} : null;

  const all = data?.tickets;
  const me = data?.me;
  const projects = useMemo(() => [...new Map((all ?? []).map(({ project }) => [project.key, project.name]))].map(([value, label]) => ({ value, label })), [all]);
  // A project whose last ticket went away no longer filters: nothing hides behind a button that is gone.
  const project = projects.some(({ value }) => value === filters.project) ? filters.project : null;
  const keyword = filters.search.trim().toLowerCase();
  // What every filter but the status leaves, so that each status can say how many it would show.
  const scoped = useMemo(
    () =>
      (all ?? [])
        .filter((ticket) => me && inScope(ticket, filters.scope, me))
        .filter((ticket) => project === null || ticket.project.key === project)
        .filter((ticket) => !keyword || `#${ticket.id} ${ticket.title}\n${ticket.content}\n${ticket.submitter ?? ""}`.toLowerCase().includes(keyword)),
    [all, me, filters.scope, project, keyword],
  );
  const visible = useMemo(() => scoped.filter(({ status }) => filters.status === null || status === filters.status).sort((a, b) => urgency(b) - urgency(a)), [scoped, filters.status]);
  // Open and ended tickets are read apart, so only what is shown can be counted.
  const counted = (status: Status, label: string) => (Boolean(ended(status)) === Boolean(closed) && (!closed || status === closed) ? `${label} ${scoped.filter((ticket) => ticket.status === status).length}` : label);
  const filtered = filters.status !== null || project !== null || Boolean(keyword);
  const open = (ticket: Ticket, more: Record<string, string> = {}) => props.openScreen({ screenId: "tickets", params: { server: data?.server ?? "", id: String(ticket.id), ...more } });

  const header = data ? (
    <>
      <View style={styles.filters}>
        <Options
          styles={styles}
          hideLabel
          label={t("column.status")}
          value={filters.status ?? "any"}
          options={[
            { value: "any" as const, label: closed ? t("anyStatus") : `${t("anyStatus")} ${scoped.length}` },
            ...(filters.scope === "free" ? (["triage", "ready"] as const) : [...OPEN, ...CLOSED]).map((value) => ({ value, label: counted(value, word("status", value)) })),
          ]}
          onChange={(value) => setFilters({ status: value === "any" ? null : value })}
        />
        {projects.length > 1 ? (
          <Options
            styles={styles}
            hideLabel
            label={t("create.project")}
            value={project ?? ""}
            options={[{ value: "", label: t("anyProject") }, ...projects]}
            onChange={(value) => setFilters({ project: value || null })}
          />
        ) : null}
        {data.truncated ? <Text style={styles.muted}>{t(closed ? "truncatedClosed" : "truncated")}</Text> : null}
      </View>
      {stacked ? null : (
        <View style={[styles.sides, styles.topCap, styles.tableRow, styles.firstRow, styles.head]}>
          <Text style={[styles.muted, { width: styles.colStatus.width }]}>{t("column.status")}</Text>
          <Text style={[styles.muted, styles.grow]}>{t("column.ticket")}</Text>
          <Text style={[styles.muted, { width: styles.colPlace.width }]}>{t("column.place")}</Text>
          <Text style={[styles.muted, styles.colUpdated]}>{t("column.updated")}</Text>
          <Text style={[styles.muted, { width: styles.colActions.width }]}>{t("column.actions")}</Text>
        </View>
      )}
    </>
  ) : null;
  const nothing = trouble ? null : !data || list.isPlaceholderData ? (
    <Text style={styles.empty}>{t("loading")}</Text>
  ) : (
    <View style={[styles.sides, styles.bottomCap, stacked && styles.topCap, styles.nothing]}>
      <Text style={[styles.muted, { textAlign: "center" }]}>{filtered ? t("empty.filtered") : t(`empty.${filters.scope}`)}</Text>
      {filtered ? <Button styles={styles} label={t("clearFilters")} onPress={() => setFilters({ ...NO_FILTERS, scope: filters.scope })} /> : null}
      {!filtered && filters.scope !== "all" ? <Button styles={styles} label={t("showAll")} onPress={() => setFilters({ scope: "all" })} /> : null}
    </View>
  );

  // Of the open ones: while ended tickets are shown, those are not at hand.
  const waiting = (scope: Scope) => (closed || !me ? undefined : (all ?? []).filter((ticket) => inScope(ticket, scope, me)).length);
  return (
    <>
      <Tabs
        styles={styles}
        label={t("scope.label")}
        value={filters.scope}
        tabs={SCOPES.map((value) => ({ value, label: t(`scope.${value}`), icon: SCOPE_ICONS[value], count: waiting(value) }))}
        onChange={(scope) => setFilters({ scope, status: scope === "free" ? null : filters.status })}
      />
      <View style={styles.toolbar}>
        <TextInput
          accessibilityLabel={t("search")}
          style={[styles.line, !stacked && styles.grow]}
          value={filters.search}
          onChangeText={(search) => setFilters({ search })}
          placeholder={t("search")}
          placeholderTextColor={styles.colors.muted}
        />
        <Button styles={styles} kind="primary" label={`＋ ${t("action.create")}`} disabled={!data} onPress={() => setCreating(true)} />
      </View>
      {trouble ? (
        <View style={[styles.bar, { paddingTop: 0 }]}>
          <Text style={[styles.danger, styles.grow]}>{problem(trouble)}</Text>
          <Button styles={styles} label={t("retry")} disabled={list.isFetching} onPress={() => void list.refetch()} />
          <Button styles={styles} label={t("openSettings")} onPress={props.openSettings} />
        </View>
      ) : null}
      <FlatList
        style={styles.grow}
        contentContainerStyle={styles.list}
        data={visible}
        keyExtractor={(item) => String(item.id)}
        initialNumToRender={20}
        ListHeaderComponent={header}
        ListEmptyComponent={nothing}
        renderItem={({ item, index }) => (
          <Row
            styles={styles}
            stacked={stacked}
            ticket={item}
            label={`${data?.server}#${item.id}`}
            startable={Boolean(me && canStart(item, me))}
            first={stacked && index === 0}
            last={index === visible.length - 1}
            onOpen={() => open(item)}
            onAssign={me && mayMove(item, me) ? () => setAssigning(item) : undefined}
            onStart={() => open(item, { start: "1" })}
            openAgent={props.navigation ? (agentId) => props.navigation?.openAgent({ agentId }) : undefined}
          />
        )}
      />
      {assigning && me && data ? (
        <AssignModal
          styles={styles}
          server={data.server}
          ticket={assigning}
          me={me}
          onClose={() => setAssigning(null)}
          onDone={() => {
            setAssigning(null);
            void queries.invalidateQueries({ queryKey: QUERY_KEY });
          }}
        />
      ) : null}
      {origin ? (
        <NewTicketModal
          key={params.draftFrom ?? params.create}
          styles={styles}
          origin={origin}
          onClose={() => {
            setCreating(false);
            if (params.draftFrom || params.create) props.openScreen({ screenId: "tickets" });
          }}
          onCreated={({ server, id }) => {
            setCreating(false);
            void queries.invalidateQueries({ queryKey: QUERY_KEY });
            props.openScreen({ screenId: "tickets", params: { server, id: String(id) } });
          }}
        />
      ) : null}
    </>
  );
}

const urgency = ({ priority }: Ticket): number => (priority === "urgent" ? 2 : priority === "high" ? 1 : 0);

function Row(props: {
  styles: Styles;
  stacked: boolean;
  ticket: Ticket;
  /** What this ticket's sessions carry. */
  label: string;
  startable: boolean;
  first: boolean;
  last: boolean;
  onOpen(): void;
  onStart(): void;
  /** Undefined for a ticket that is not the user's to pass on. */
  onAssign?: () => void;
  openAgent?: (agentId: string) => void;
}) {
  const { styles, stacked, ticket, openAgent } = props;
  const { t, word } = useWords();
  const sessions = useAgents({ where: (agent) => agent.labels[TICKET_LABEL] === props.label, orderBy: ["lastActivityAt", "desc"] });
  const high = urgency(ticket);
  return (
    <View style={[styles.sides, props.first && styles.topCap, props.last && styles.bottomCap]}>
      <View style={[styles.tableRow, props.first && styles.firstRow]}>
        <View style={styles.colStatus}>
          <Text style={styles.small}>{word("status", ticket.status)}</Text>
          {sessions[0] ? <SessionState styles={styles} session={sessions[0]} /> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`#${ticket.id} ${ticket.title}`} onPress={props.onOpen} style={styles.colTicket}>
          <Text style={styles.title} numberOfLines={2}>
            {high ? <Text style={high > 1 ? styles.danger : styles.warning}>{word("priority", ticket.priority)} </Text> : null}
            <Text style={styles.number}>#{ticket.id} </Text>
            {ticket.title}
          </Text>
          <Text style={styles.muted} numberOfLines={1}>
            {ticket.content.replace(/[#*`>]+/gu, "").replace(/\s+/gu, " ").trim()}
          </Text>
        </Pressable>
        <View style={styles.colPlace}>
          <Text style={styles.small} numberOfLines={1}>
            {ticket.project.name}
          </Text>
          <Text style={styles.muted} numberOfLines={1}>
            {ticket.assignee?.name ?? t("unassigned")}
          </Text>
        </View>
        <Text style={[styles.number, styles.colUpdated]}>{shortTime(ticket.updated_at)}</Text>
        <View style={styles.colActions}>
          {/* With a session on it, another is started from the ticket, where the user sees the first. */}
          {props.startable && !(ticket.status === "working" && sessions[0]) ? <IconButton styles={styles} showLabel={stacked} icon="Play" label={t("action.start")} onPress={props.onStart} /> : null}
          {props.onAssign ? <IconButton styles={styles} showLabel={stacked} icon="UserPlus" label={t("action.assign")} onPress={props.onAssign} /> : null}
          {sessions[0] && openAgent ? <SessionButton styles={styles} showLabel={stacked} session={sessions[0]} openAgent={openAgent} /> : null}
        </View>
      </View>
    </View>
  );
}

function SessionButton(props: { styles: Styles; showLabel: boolean; session: AgentRef; openAgent(agentId: string): void }) {
  const { t } = useWords();
  const id = useAgent(props.session, (agent) => agent.id);
  return id ? <IconButton styles={props.styles} showLabel={props.showLabel} icon="MessageSquare" label={t("openSession")} onPress={() => props.openAgent(id)} /> : null;
}

/** What the user should know of the session without opening it: that it works, failed or waits for a permission. */
function SessionState({ styles, session }: { styles: Styles; session: AgentRef }) {
  const { t } = useWords();
  const state = useAgent(session, (agent) => (agent.requiresAttention && agent.attentionReason === "permission" ? "permission" : agent.status));
  if (state === "running") return <Text style={styles.muted}>{t("agent.running")}</Text>;
  if (state === "permission") return <Text style={styles.warning}>{t("agent.permission")}</Text>;
  return state === "error" ? <Text style={styles.danger}>{t("agent.error")}</Text> : null;
}
