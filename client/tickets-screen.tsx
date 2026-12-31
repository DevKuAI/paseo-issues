import { type AgentRef, type PluginScreenProps, useAgent, useAgents, useRpc, useSubscription } from "@getpaseo/plugin/client";
import { FlatList, TextInput } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { CATEGORIES, CLOSED, OPEN, SCOPES, type Scope, type Status, TICKET_LABEL, type Ticket, inScope, listTickets, unconfirmed, watchTickets } from "../shared/contracts";
import { canStart } from "./actions";
import { AssignModal } from "./assign-modal";
import { keep, take, useKept } from "./kept";
import { Button, IconButton, Options, type Styles, Tabs, Trouble, useFocus, useStacked, useStyles } from "./kit";
import { Login } from "./login";
import { answer, useWords } from "./messages";
import { NewTicketModal, type Origin } from "./new-ticket";
import { ReleaseModal } from "./release-modal";
import { SetupScreen } from "./setup-screen";
import { TicketDetail } from "./ticket-detail";

export const QUERY_KEY = ["paseo-issues"];

const SCOPE_ICONS: Record<Scope, string> = { mine: "CircleUser", free: "Inbox", all: "Layers" };

/** `at` is the press on the sidebar that set them. */
type Filters = { scope: Scope; status: Status | null; project: string | null; search: string; at?: string };
const NO_FILTERS: Filters = { scope: "mine", status: null, project: null, search: "" };
const ended = (status: Status | null) => CLOSED.find((item) => item === status) ?? null;

/** The ticket the user went to from the list, for the list to go on from there. */
const LEFT_FOR = "left-for";

/** The list, or with an id in its params a ticket. */
export function TicketsScreen(props: PluginScreenProps & { openSettings(): void }) {
  const { params } = props;
  const { stacked, onLayout } = useStacked(props.layout.compact);
  const styles = useStyles(props.theme, stacked);
  const [filters, setFilters] = useKept("filters", NO_FILTERS);
  const queries = useQueryClient();
  useSubscription(watchTickets, {}, () => void queries.invalidateQueries({ queryKey: QUERY_KEY }));
  // The sidebar opens the list on one of its counts; `at` is another one for each press, which sets it again.
  const scope = SCOPES.find((item) => item === params.scope);
  const status = OPEN.find((item) => item === params.status) ?? null;
  useEffect(() => {
    if (scope && params.at !== filters.at) setFilters({ ...NO_FILTERS, scope, status, at: params.at });
  }, [scope, status, params.at, filters.at, setFilters]);

  const id = Number(params.id);
  const { server } = params;
  return (
    <View style={styles.screen} onLayout={onLayout}>
      {params.setup ? (
        <SetupScreen {...props} styles={styles} />
      ) : id && server ? (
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
  const [assigning, setAssigning] = useState<{ server: string; ticket: Ticket } | null>(null);
  const [releasing, setReleasing] = useState(false);
  // Opening another screen leaves this one alive behind it, params and all: it has to know that its dialog is over.
  const asked = params.create;
  const [settled, setSettled] = useState<string | undefined>();
  if (!asked && settled) setSettled(undefined);
  const origin: Origin | null = asked && asked !== settled ? { given: params.create } : creating ? {} : null;
  const closeNew = () => {
    setCreating(false);
    setSettled(asked);
  };
  const [signingIn, setSigningIn] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [leftFor] = useState(() => take(LEFT_FOR));
  // The focus goes there once: a search must not lose it when the ticket comes and goes.
  const [returned, setReturned] = useState(leftFor === undefined);
  useEffect(() => {
    if (data) setReturned(true);
  }, [data]);

  const all = data?.tickets;
  const me = data?.me;
  // By category too, once there are both. The colon keeps them apart from the keys of projects.
  const projects = useMemo(() => {
    const there = CATEGORIES.filter((category) => all?.some(({ project }) => project.category === category));
    const names = new Map((all ?? []).map(({ project }) => [project.key, project.name]));
    return [...(there.length > 1 ? there.map((category) => ({ value: `:${category}`, label: t(`category.${category}`) })) : []), ...[...names].map(([value, label]) => ({ value, label }))];
  }, [all, t]);
  // A project whose last ticket went away no longer filters: nothing hides behind a button that is gone.
  const project = projects.some(({ value }) => value === filters.project) ? filters.project : null;
  const keyword = filters.search.trim().toLowerCase();
  // What every filter but the status leaves, so that each status can say how many it would show.
  const scoped = useMemo(
    () =>
      (all ?? [])
        .filter((ticket) => me && inScope(ticket, filters.scope, me))
        .filter((ticket) => project === null || ticket.project.key === project || `:${ticket.project.category}` === project)
        .filter((ticket) => !keyword || `#${ticket.id} ${ticket.title}\n${ticket.content}\n${ticket.submitter ?? ""}`.toLowerCase().includes(keyword)),
    [all, me, filters.scope, project, keyword],
  );
  const visible = useMemo(() => scoped.filter(({ status }) => filters.status === null || status === filters.status).sort((a, b) => urgency(b) - urgency(a)), [scoped, filters.status]);
  // Open and ended tickets are read apart, so only what is shown can be counted.
  const counted = (status: Status, label: string) => (Boolean(ended(status)) === Boolean(closed) && (!closed || status === closed) ? `${label} ${scoped.filter((ticket) => ticket.status === status).length}` : label);
  const filtered = filters.status !== null || project !== null || Boolean(keyword);
  const open = (ticket: Ticket, more: Record<string, string> = {}) => {
    keep(LEFT_FOR, ticket.id);
    props.openScreen({ screenId: "tickets", params: { server: data?.server ?? "", id: String(ticket.id), ...more } });
  };
  const back = visible.findIndex(({ id }) => id === leftFor);
  const chosen = [filters.status && word("status", filters.status), projects.find(({ value }) => value === project)?.label].filter(Boolean).join(" · ");

  const header = data ? (
    <>
      <View style={styles.filters}>
        {stacked && !filtering ? null : (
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
        )}
        {projects.length > 1 && (!stacked || filtering) ? (
          <Options
            styles={styles}
            hideLabel
            label={t("create.project")}
            value={project ?? ""}
            options={[{ value: "", label: t("anyProject") }, ...projects]}
            onChange={(value) => setFilters({ project: value || null })}
          />
        ) : null}
        {filters.status === "accepted" && visible.length ? (
          <View style={styles.row}>
            <Button styles={styles} kind="primary" label={t("release.open")} onPress={() => setReleasing(true)} />
          </View>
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
  // Signed in, the list would come up before the sign-in has heard of it.
  if (trouble === "not_connected" || params.login || signingIn) return <Login styles={styles} address={params.address} openSettings={props.openSettings} onWaiting={setSigningIn} onDone={() => props.openScreen({ screenId: "tickets", params: { setup: "1" } })} />;
  return (
    <>
      <Tabs
        // The ticket the user comes back from may no longer be in the list.
        takeFocus={!returned && Boolean(data) && back < 0}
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
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={`＋ ${t("action.create")}`} disabled={!data} onPress={() => setCreating(true)} />
          {stacked && data ? <Button styles={styles} expanded={filtering} label={chosen ? t("filterBy", { what: chosen }) : t("filter")} onPress={() => setFiltering(!filtering)} /> : null}
        </View>
      </View>
      {trouble ? (
        <View style={[styles.bar, { paddingTop: 0 }]}>
          <View style={styles.grow}>
            <Trouble styles={styles} text={problem(trouble)} busy={list.isFetching} onRetry={() => void list.refetch()} openSettings={props.openSettings} />
          </View>
        </View>
      ) : null}
      <FlatList
        style={styles.grow}
        contentContainerStyle={styles.list}
        data={visible}
        keyExtractor={(item) => String(item.id)}
        // Down to the ticket to go on from, which scrolls into view with the focus.
        initialNumToRender={Math.max(20, back + 1)}
        ListHeaderComponent={header}
        ListEmptyComponent={nothing}
        renderItem={({ item, index }) => (
          <Row
            styles={styles}
            stacked={stacked}
            ticket={item}
            label={`${data?.server}#${item.id}`}
            startable={Boolean(me && canStart(item, me)) && !unconfirmed(item)}
            first={stacked && index === 0}
            last={index === visible.length - 1}
            takeFocus={!returned && index === back}
            onOpen={() => open(item)}
            onAssign={() => setAssigning({ server: data?.server ?? "", ticket: item })}
            onStart={() => open(item, { start: "1" })}
            openAgent={props.navigation ? (agentId) => props.navigation?.openAgent({ agentId }) : undefined}
          />
        )}
      />
      {assigning && me ? (
        <AssignModal
          styles={styles}
          server={assigning.server}
          ticket={assigning.ticket}
          me={me}
          onClose={() => setAssigning(null)}
          onDone={() => {
            setAssigning(null);
            void queries.invalidateQueries({ queryKey: QUERY_KEY });
          }}
        />
      ) : null}
      {releasing && data ? <ReleaseModal styles={styles} server={data.server} tickets={visible} onClose={() => setReleasing(false)} onChanged={() => void queries.invalidateQueries({ queryKey: QUERY_KEY })} /> : null}
      {origin ? (
        <NewTicketModal
          key={asked}
          styles={styles}
          origin={origin}
          onClose={() => {
            closeNew();
            if (asked) props.openScreen({ screenId: "tickets" });
          }}
          onCreated={({ server, id }) => {
            closeNew();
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
  takeFocus: boolean;
  onOpen(): void;
  onStart(): void;
  onAssign(): void;
  openAgent?: (agentId: string) => void;
}) {
  const { styles, stacked, ticket, openAgent } = props;
  const { t, word, when } = useWords();
  const about = `#${ticket.id}`;
  const link = useFocus<View>(props.takeFocus);
  const sessions = useAgents({ where: (agent) => agent.labels[TICKET_LABEL] === props.label, orderBy: ["lastActivityAt", "desc"] });
  const high = urgency(ticket);
  return (
    <View style={[styles.sides, props.first && styles.topCap, props.last && styles.bottomCap]}>
      <View style={[styles.tableRow, props.first && styles.firstRow]}>
        <View style={styles.colStatus}>
          <Text style={styles.small}>{word("status", ticket.status)}</Text>
          {unconfirmed(ticket) ? <Text style={styles.warning}>{t("confirm.short")}</Text> : null}
          {sessions[0] ? <SessionState styles={styles} session={sessions[0]} /> : null}
        </View>
        <Pressable ref={link} accessibilityRole="button" accessibilityLabel={`#${ticket.id} ${ticket.title}`} onPress={props.onOpen} style={styles.colTicket}>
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
        <Text style={[styles.number, styles.colUpdated]}>{when(ticket.updated_at)}</Text>
        <View style={styles.colActions}>
          {/* With a session on it, another is started from the ticket, where the user sees the first. */}
          {props.startable && !(ticket.status === "working" && sessions[0]) ? <IconButton styles={styles} showLabel={stacked} icon="Play" label={t("action.start")} about={about} onPress={props.onStart} /> : stacked ? null : <View style={styles.noAction} />}
          <IconButton styles={styles} showLabel={stacked} icon="UserPlus" label={t("action.assign")} about={about} onPress={props.onAssign} />
          {sessions[0] && openAgent ? <SessionButton styles={styles} showLabel={stacked} about={about} session={sessions[0]} openAgent={openAgent} /> : null}
        </View>
      </View>
    </View>
  );
}

function SessionButton(props: { styles: Styles; showLabel: boolean; about: string; session: AgentRef; openAgent(agentId: string): void }) {
  const { t } = useWords();
  const id = useAgent(props.session, (agent) => agent.id);
  return id ? <IconButton styles={props.styles} showLabel={props.showLabel} icon="MessageSquare" label={t("openSession")} about={props.about} onPress={() => props.openAgent(id)} /> : null;
}

/** What the user should know of the session without opening it: that it works, failed or waits for a permission. */
function SessionState({ styles, session }: { styles: Styles; session: AgentRef }) {
  const { t } = useWords();
  const state = useAgent(session, (agent) => (agent.requiresAttention && agent.attentionReason === "permission" ? "permission" : agent.status));
  if (state === "running") return <Text style={styles.muted}>{t("agent.running")}</Text>;
  if (state === "permission") return <Text style={styles.warning}>{t("agent.permission")}</Text>;
  return state === "error" ? <Text style={styles.danger}>{t("agent.error")}</Text> : null;
}
