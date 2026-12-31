import type { RpcOutput } from "@getpaseo/plugin";
import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { Markdown, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { BATCH, CATEGORIES, type Planned, type ProjectSettings, applyPlan, askForPlan, fetchProjects, getPlan, readSetup } from "../shared/contracts";
import { useChoice } from "./choice";
import { forget, peek, take, useKept, useShared } from "./kept";
import { Button, Field, Heading, IconButton, Options, Problem, type Styles, Switch, Trouble } from "./kit";
import { useWords } from "./messages";
import { demote } from "./text";

const QUERY_KEY = ["paseo-issues", "setup"];

/** Where an agent helps to set up this computer and the projects of the ticket server. It proposes; the user applies. */
export function SetupScreen(props: PluginScreenProps & { styles: Styles; openSettings(): void }) {
  const { styles, params } = props;
  const { t, problem } = useWords();
  const read = useRpc(readSetup);
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => read({}), retry: false });
  const { data } = query;
  return (
    <ScrollView style={styles.grow} contentContainerStyle={styles.page} stickyHeaderIndices={[0]}>
      <View style={styles.pageBar}>
        <IconButton styles={styles} showLabel icon="ArrowLeft" label={t("back")} onPress={() => props.openScreen({ screenId: "tickets" })} />
        <View style={styles.grow} />
        <IconButton styles={styles} icon="RefreshCw" label={t("refresh")} disabled={query.isFetching} onPress={() => void query.refetch()} />
      </View>
      <View style={styles.section}>
        <Heading styles={styles} level={1}>
          {t("setup.title")}
        </Heading>
        <Text style={styles.muted}>{t("setup.about")}</Text>
      </View>
      {query.error ? <Trouble styles={styles} text={problem(query.error)} busy={query.isFetching} onRetry={() => void query.refetch()} openSettings={props.openSettings} /> : null}
      {!data && !query.error ? <Text style={styles.empty}>{t("loading")}</Text> : null}
      {data ? (
        <>
          <Here styles={styles} server={data.server} projects={data.projects} openAgent={(agentId) => props.navigation?.openAgent({ agentId })} />
          {data.admin ? (
            <Projects key={data.server} styles={styles} data={data} agentId={params.setupFrom ?? null} given={params.setupGiven} openAgent={(agentId) => props.navigation?.openAgent({ agentId })} />
          ) : (
            <View style={styles.card}>
              <Heading styles={styles} level={2}>
                {t("setup.projects")}
              </Heading>
              <Text style={styles.muted}>{t("setup.notAdmin")}</Text>
            </View>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

type Setup = { server: string; projects: readonly { key: string; name: string; repoUrl: string | null; path: string | null }[]; checkouts: readonly { name: string; path: string; key: string | null }[] };

/** Which of the user's projects are on this computer, and an agent to fetch the others. */
function Here(props: { styles: Styles; server: string; projects: Setup["projects"]; openAgent(agentId: string): void }) {
  const { styles, projects } = props;
  const { t, problem } = useWords();
  const picker = useChoice(styles);
  const run = useRpc(fetchProjects);
  const [asking, setAsking] = useState(false);
  const missing = projects.filter(({ path }) => !path);
  const fetchable = missing.filter(({ repoUrl }) => repoUrl);
  const [without, setWithout] = useState<readonly string[]>([]);
  const wanted = fetchable.filter(({ key }) => !without.includes(key)).slice(0, BATCH);
  const send = useMutation({
    mutationFn: (choiceId: string) => run({ server: props.server, choiceId, keys: wanted.map(({ key }) => key), language: t("create.language") }),
    onSuccess: ({ agentId }) => {
      picker.remember();
      setAsking(false);
      props.openAgent(agentId);
    },
  });
  return (
    <View style={styles.card}>
      <Heading styles={styles} level={2}>
        {t("setup.here")}
      </Heading>
      <Text style={styles.muted}>{projects.length ? t("setup.matched", { found: projects.length - missing.length, all: projects.length }) : t("settings.noProjects")}</Text>
      {missing.map(({ key, name, repoUrl }) => (
        <View key={key}>
          <Text style={styles.text}>{name}</Text>
          <Text style={styles.muted}>{repoUrl ?? t("setup.noAddress")}</Text>
        </View>
      ))}
      {fetchable.length ? (
        asking ? (
          <>
            <Picks
              styles={styles}
              label={t("setup.which", { max: BATCH })}
              items={fetchable.map(({ key, name }) => ({ value: key, label: name }))}
              chosen={wanted.map(({ key }) => key)}
              onChange={(keys) => setWithout(fetchable.filter(({ key }) => !keys.includes(key)).map(({ key }) => key))}
            />
            {picker.fields}
            <Problem styles={styles} text={picker.missing ? t("start.noChoice") : send.error ? problem(send.error) : null} />
            <View style={styles.row}>
              <Button
                styles={styles}
                kind="primary"
                label={send.isPending ? t("start.starting") : t("setup.fetch", { count: wanted.length })}
                disabled={send.isPending || picker.none || !wanted.length}
                onPress={() => (picker.choice ? send.mutate(picker.choice.id) : picker.need())}
              />
              <Button styles={styles} label={t("cancel")} onPress={() => setAsking(false)} />
            </View>
          </>
        ) : (
          <View style={styles.row}>
            <Button styles={styles} label={t("setup.fetch", { count: fetchable.length })} onPress={() => setAsking(true)} />
          </View>
        )
      ) : null}
    </View>
  );
}

/** Any number of things to pick, up to a batch: more than that cannot be chosen. */
function Picks<Value extends string>(props: { styles: Styles; label: string; items: readonly { value: Value; label: string }[]; chosen: readonly Value[]; onChange(chosen: readonly Value[]): void; disabled?: boolean }) {
  const { styles, chosen } = props;
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.muted}>{props.label}</Text>
      <View style={styles.row} role="group" aria-label={props.label}>
        {props.items.map(({ value, label }) => {
          const active = chosen.includes(value);
          return (
            <Button
              key={value}
              styles={styles}
              label={label}
              active={active}
              disabled={props.disabled || (!active && chosen.length >= BATCH)}
              onPress={() => props.onChange(active ? chosen.filter((item) => item !== value) : [...chosen, value])}
            />
          );
        })}
      </View>
    </View>
  );
}

/** What was typed after the command, for the page it opens. */
export type GivenSetup = { request: string; path: string | null };

/** What to change, by an agent, and the changes it proposes. */
function Projects(props: { styles: Styles; data: Setup; agentId: string | null; given?: string; openAgent(agentId: string): void }) {
  const { styles, data } = props;
  const { t, problem } = useWords();
  const draftKey = `setup:${data.server}:`;
  const [given] = useState(() => (props.given && peek(props.given) !== undefined ? (take(props.given) as GivenSetup) : undefined));
  const [request, setRequest] = useKept(`${draftKey}request`, given?.request ?? "");
  const fresh = data.checkouts.filter(({ key }) => key === null);
  const [paths, setPaths] = useKept<readonly string[]>(`${draftKey}paths`, given?.path ? [given.path] : []);
  useEffect(() => {
    if (!given) return;
    setRequest(given.request);
    setPaths(given.path ? [given.path] : []);
  }, [given, setRequest, setPaths]);
  /** The plan that is shown. */
  const [asked, setAsked] = useShared<string | null>(`${draftKey}asked`, null);
  const chosen = paths.filter((path) => fresh.some((item) => item.path === path)).slice(0, BATCH);
  const [busy] = useShared(busyKey(asked), false);
  const picker = useChoice(styles);
  const [missing, setMissing] = useState(false);
  const run = useRpc(askForPlan);
  const send = useMutation({
    mutationFn: () => run({ server: data.server, agentId: props.agentId, choiceId: picker.choice?.id ?? null, paths: chosen, request: request.trim(), language: t("create.language") }),
    onSuccess: ({ plan }) => {
      if (!props.agentId) picker.remember();
      if (asked) forget(planDraft(asked));
      setAsked(plan);
    },
  });
  const submit = () => {
    if (!request.trim() && !chosen.length) return setMissing(true);
    if (!props.agentId && !picker.choice) return picker.need();
    send.mutate();
  };
  return (
    <>
      <View style={styles.card}>
        <Heading styles={styles} level={2}>
          {t("setup.projects")}
        </Heading>
        <Field
          styles={styles}
          label={t("setup.request")}
          value={request}
          onChange={(text) => {
            setRequest(text);
            setMissing(false);
          }}
          placeholder={t("setup.requestHint")}
          error={missing ? t("setup.needRequest") : null}
        />
        {fresh.length ? (
          <Picks
            styles={styles}
            label={t("setup.fresh", { max: BATCH })}
            items={fresh.map(({ name, path }) => ({ value: path, label: name }))}
            chosen={chosen}
            onChange={(next) => {
              setPaths(next);
              setMissing(false);
            }}
          />
        ) : null}
        {props.agentId ? <Text style={styles.muted}>{t("setup.thisSession")}</Text> : picker.fields}
        <Problem styles={styles} text={picker.missing ? t("start.noChoice") : send.error ? problem(send.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind={asked ? undefined : "primary"} label={send.isPending ? t("start.starting") : t("setup.ask")} disabled={send.isPending || busy || (!props.agentId && picker.none)} onPress={submit} />
        </View>
      </View>
      {asked ? (
        <Plan
          key={asked}
          styles={styles}
          server={data.server}
          id={asked}
          openAgent={props.openAgent}
          onClose={() => {
            forget(planDraft(asked));
            setAsked(null);
          }}
        />
      ) : null}
    </>
  );
}

/** What the user made of a plan is kept under this, until they close it or ask for another. */
const planDraft = (id: string) => `setup-plan:${id}:`;
/** Whether changes of it are being sent, or it is being compared: that goes on when the page is left. */
const busyKey = (id: string | null) => `${planDraft(id ?? "")}busy`;
type PlanData = RpcOutput<typeof getPlan>;
type Edits = Readonly<Record<string, Partial<ProjectSettings>>>;
const of = <Value,>(all: Readonly<Record<string, Value>>, key: string): Value | undefined => (Object.hasOwn(all, key) ? all[key] : undefined);

/** A change with what the user corrected in it. */
const corrected = (change: Planned, edits: Edits): Partial<ProjectSettings> => ({ ...change.set, ...of(edits, change.key) });
const same = (a: unknown, b: unknown) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);
/** Whether applying it would change anything. */
const changes = ({ seen }: Planned, set: Partial<ProjectSettings>) => !seen || Object.entries(set).some(([name, value]) => !same(seen[name as keyof ProjectSettings], value));

function Plan(props: { styles: Styles; server: string; id: string; openAgent(agentId: string): void; onClose(): void }) {
  const { styles, server, id } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  const queries = useQueryClient();
  const load = useRpc(getPlan);
  const read = () => load({ server, plan: id });
  // The list stays as it was first read: what the user looks at does not change under them.
  const [held, setHeld] = useShared<PlanData | null>(`${planDraft(id)}held`, null);
  const plan = useQuery({ queryKey: [...QUERY_KEY, "plan", server, id], queryFn: read, enabled: !held, refetchInterval: ({ state }) => (state.data?.state === "writing" ? 2_000 : false), retry: false });
  useEffect(() => {
    if (!held && plan.data?.state === "written") setHeld(plan.data);
  }, [held, plan.data, setHeld]);
  const shown = held ?? plan.data;
  /** Only the fields that the user touched. */
  const [edits, setEdits] = useShared<Edits>(`${planDraft(id)}edits`, {});
  const [out, setOut] = useShared<readonly string[]>(`${planDraft(id)}out`, []);
  /** What was applied, by key, with its name. */
  const [done, setDone] = useShared<Readonly<Record<string, string>>>(`${planDraft(id)}done`, {});
  const [failed, setFailed] = useShared<Readonly<Record<string, string>>>(`${planDraft(id)}failed`, {});
  const [locked, setLocked] = useShared(busyKey(id), false);
  const open = (held?.changes ?? []).filter(({ key }) => of(done, key) === undefined);
  const ready = open.filter((change) => !out.includes(change.key) && changes(change, corrected(change, edits)));
  const run = useRpc(applyPlan);
  const apply = useMutation({
    mutationFn: async () => {
      let count = 0;
      for (const change of ready) {
        const { key, seen } = change;
        // For one to add, `set` has every field; the empty ones only please the types.
        const project = { ...(seen ?? { name: key, repo_url: "", default_branch: "main", category: "client" as const, needs_confirmation: true, member_ids: [] }), ...corrected(change, edits) };
        try {
          await run({ server, key, seen, project });
          setDone((all) => ({ ...all, [key]: project.name }));
          setFailed((all) => Object.fromEntries(Object.entries(all).filter(([name]) => name !== key)));
          count++;
        } catch (error) {
          setFailed((all) => ({ ...all, [key]: problem(error) }));
        }
      }
      return count;
    },
    // What is being sent is what is on the screen.
    onMutate: () => setLocked(true),
    onSettled: () => setLocked(false),
    onSuccess: (count) => {
      if (count) toast.show(t("setup.applied", { count }), { variant: "success" });
      void queries.invalidateQueries({ queryKey: ["paseo-issues"] });
    },
  });
  /** Compares with what the projects are now, after someone changed one of them. Until that is known, the list stays as it is. */
  const again = useMutation({
    mutationFn: read,
    onMutate: () => setLocked(true),
    onSettled: () => setLocked(false),
    onSuccess: (now) => {
      if (now.state !== "written") return;
      setHeld(now);
      setFailed({});
    },
  });
  const state = shown?.state;
  // Of what was applied just now, that it is there is no news.
  const left = (shown?.left ?? []).filter(({ why, about }) => why !== "is_project" || of(done, about) === undefined);
  const lost = again.data && again.data.state !== "written";
  return (
    <View style={styles.card}>
      <Heading styles={styles} level={2}>
        {t("setup.plan")}
      </Heading>
      {plan.isLoading || state === "writing" ? (
        <Text role="status" style={styles.muted}>
          {t("setup.writing")}
        </Text>
      ) : null}
      <Problem styles={styles} text={plan.error && !held ? problem(plan.error) : state === "failed" ? problem(new Error("not_a_plan")) : state === null ? t("setup.gone") : null} />
      {shown?.notes ? <Markdown>{demote(shown.notes)}</Markdown> : null}
      {left.map(({ why, about }) => (
        <Text key={`${why} ${about}`} style={styles.warning}>
          {t(`setup.left.${why}`, { about })}
        </Text>
      ))}
      {Object.entries(done).map(([key, name]) => (
        <Text key={key} style={styles.text}>
          {name} · {t("setup.isDone")}
        </Text>
      ))}
      {held && !open.length && !Object.keys(done).length ? <Text style={styles.muted}>{t("setup.nothing")}</Text> : null}
      {open.map((change) => (
        <Change
          key={change.key}
          styles={styles}
          change={change}
          set={corrected(change, edits)}
          people={held?.people ?? []}
          included={!out.includes(change.key)}
          locked={locked}
          error={of(failed, change.key) ?? null}
          onEdit={(part) => setEdits((all) => ({ ...all, [change.key]: { ...of(all, change.key), ...part } }))}
          onInclude={(yes) => setOut((keys) => (yes ? keys.filter((key) => key !== change.key) : [...keys, change.key]))}
        />
      ))}
      <Problem styles={styles} text={again.error ? problem(again.error) : lost ? t("setup.gone") : null} />
      <View style={styles.row}>
        {ready.length ? <Button styles={styles} kind="primary" label={apply.isPending ? t("setup.applying") : t("setup.apply", { count: ready.length })} disabled={locked} onPress={() => apply.mutate()} /> : null}
        {Object.keys(failed).length ? <Button styles={styles} label={t("setup.again")} disabled={locked} onPress={() => again.mutate()} /> : null}
        {shown?.agentId ? <Button styles={styles} label={t("openSession")} onPress={() => props.openAgent(shown.agentId ?? "")} /> : null}
        <Button styles={styles} label={held && !ready.length ? t("setup.close") : t("setup.discard")} disabled={locked} onPress={props.onClose} />
      </View>
    </View>
  );
}

/** One project. Of one that exists all that would be sent is shown, and only that, with what it is now. */
function Change(props: { styles: Styles; change: Planned; set: Partial<ProjectSettings>; people: PlanData["people"]; included: boolean; locked: boolean; error: string | null; onEdit(part: Partial<ProjectSettings>): void; onInclude(yes: boolean): void }) {
  const { styles, change, set, people, included, locked, onEdit } = props;
  const { t } = useWords();
  const { seen } = change;
  // Two people may have one name.
  const nameOf = (id: number) => {
    const { name = "", active = true } = people.find((item) => item.id === id) ?? {};
    const unique = name && people.filter((item) => item.name === name).length === 1 ? name : `${name} #${id}`.trim();
    return active ? unique : t("setup.inactive", { name: unique });
  };
  const names = (ids: readonly number[]) => ids.map(nameOf).join("、") || t("setup.nobody");
  const was = (value: string) => (seen ? t("setup.was", { value }) : undefined);
  const title = t(seen ? "setup.change" : "setup.add", { name: seen?.name ?? set.name ?? "", key: change.key });
  const { name, repo_url, default_branch, category, needs_confirmation, member_ids } = set;
  return (
    <View style={[styles.event, { gap: 12 }]}>
      <Switch styles={styles} label={title} value={included} disabled={locked} onChange={props.onInclude} />
      {included ? (
        <>
          {name !== undefined ? <Field styles={styles} single disabled={locked} label={t("setup.name")} value={name} onChange={(text) => onEdit({ name: text })} maxLength={120} hint={was(seen?.name ?? "")} /> : null}
          {repo_url === undefined ? null : seen ? (
            <Field styles={styles} single disabled={locked} label={t("setup.address")} value={repo_url} onChange={(text) => onEdit({ repo_url: text })} maxLength={500} hint={was(seen.repo_url || t("setup.noAddress"))} />
          ) : (
            <Text style={styles.muted}>{t("setup.addressIs", { address: repo_url })}</Text>
          )}
          {default_branch !== undefined ? <Field styles={styles} single disabled={locked} label={t("setup.branch")} value={default_branch} onChange={(text) => onEdit({ default_branch: text })} maxLength={200} hint={was(seen?.default_branch ?? "")} /> : null}
          {category !== undefined ? (
            <Options styles={styles} disabled={locked} label={t("setup.category")} hint={was(seen ? t(`category.${seen.category}`) : "") ?? t("setup.categoryHint")} value={category} options={CATEGORIES.map((value) => ({ value, label: t(`category.${value}`) }))} onChange={(value) => onEdit({ category: value })} />
          ) : null}
          {needs_confirmation !== undefined ? (
            <Switch styles={styles} disabled={locked} label={t("setup.confirmation")} hint={was(t(seen?.needs_confirmation ? "setup.on" : "setup.off")) ?? t("setup.confirmationHint")} value={needs_confirmation} onChange={(yes) => onEdit({ needs_confirmation: yes })} />
          ) : null}
          {member_ids !== undefined ? (
            <View style={{ gap: 4 }}>
              <Text style={styles.muted}>{t("setup.members")}</Text>
              <View style={styles.row} role="group" aria-label={t("setup.members")}>
                {/* Someone in it whose account was switched off is there too, to be seen and taken out. */}
                {[...new Set([...people.filter(({ active }) => active).map(({ id }) => id), ...(seen?.member_ids ?? []), ...member_ids])].map((id) => (
                  <Button key={id} styles={styles} label={nameOf(id)} active={member_ids.includes(id)} disabled={locked} onPress={() => onEdit({ member_ids: member_ids.includes(id) ? member_ids.filter((item) => item !== id) : [...member_ids, id] })} />
                ))}
              </View>
              <Text style={styles.muted}>{was(names(seen?.member_ids ?? [])) ?? t("setup.membersHint")}</Text>
            </View>
          ) : null}
          <Problem styles={styles} text={props.error} />
        </>
      ) : null}
    </View>
  );
}
