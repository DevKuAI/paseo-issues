import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, type SettingsInputHandle, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Text } from "react-native";
import { type Preferences, getConnection, listProjects, pathKey, preferences, saveConnection } from "../shared/contracts";
import { useStyles } from "./kit";
import { useWords } from "./messages";

const QUERY_KEY = ["paseo-issues"];
/** Where each feature is, so that the settings are a map of the plugin too. */
const GUIDE = ["flow", "list", "confirm", "work", "review", "live", "handover", "command", "setup", "news", "keys", "data"] as const;

export function SettingsScreen({ theme, layout, open }: PluginSurfaceProps & { open(params: Record<string, string>): void }) {
  const styles = useStyles(theme, layout.compact);
  const { t, problem } = useWords();
  const toast = useToast();
  const queries = useQueryClient();
  const read = useRpc(getConnection);
  const connection = useQuery({ queryKey: [...QUERY_KEY, "connection"], queryFn: () => read({}), retry: false });
  const readProjects = useRpc(listProjects);
  const projects = useQuery({ queryKey: [...QUERY_KEY, "projects"], queryFn: () => readProjects({}), enabled: Boolean(connection.data?.me), retry: false });
  const settings = useSettings(preferences);
  const [url, setUrl] = useState<string | null>(null);
  const [token, setToken] = useState("");
  // A token that was tried with one address is not carried over to another.
  const [tried, setTried] = useState(false);
  const tokenInput = useRef<SettingsInputHandle>(null);
  const clearToken = () => {
    setToken("");
    setTried(false);
    tokenInput.current?.replaceText("");
  };
  const [prefix, setPrefix] = useState<string | null>(null);

  const write = useRpc(saveConnection);
  const connect = useMutation({
    mutationFn: () => write({ url: url ?? connection.data?.url ?? "", token: token.trim() || undefined }),
    onMutate: () => setTried(true),
    onSuccess: ({ me }) => {
      toast.show(t("settings.connected", { name: me.name }), { variant: "success" });
      clearToken();
      // Nothing read from the last server or account stays.
      void queries.resetQueries({ queryKey: QUERY_KEY });
    },
  });
  const save = async (change: Partial<Preferences>) => {
    if (settings.status !== "ready") return;
    if (await settings.save({ ...settings.values, ...change }, settings.revision)) void queries.invalidateQueries({ queryKey: QUERY_KEY });
  };

  if (!connection.data) return <Text style={connection.isError ? styles.danger : styles.muted}>{connection.isError ? problem(connection.error) : t("loading")}</Text>;
  const { url: server, me, error, hasToken } = connection.data;
  return (
    <>
      <SettingsSection title={t("settings.connection")}>
        <SettingsCard>
          <SettingsInput label={t("settings.url")} hint={t("settings.urlHint")} placeholder="https://issues.example.com" initialValue={connection.data.url} onChangeText={(text) => {
              setUrl(text);
              if (tried) clearToken();
            }} />
          <SettingsInput label={t("settings.token")} hint={hasToken ? t("settings.tokenSaved") : t("settings.tokenHint")} secureTextEntry ref={tokenInput} onChangeText={(text) => {
              setToken(text);
              setTried(false);
            }} />
          <SettingsAction
            label={t("settings.account")}
            hint={me?.name}
            error={connect.error ? problem(connect.error) : error ? problem(error) : undefined}
            actionLabel={connect.isPending ? t("settings.saving") : t("settings.save")}
            disabled={connect.isPending}
            onPress={() => connect.mutate()}
          />
          <SettingsAction label={t("login.title")} hint={t("login.hint")} actionLabel={t("login.start")} onPress={() => open({ login: "1", ...(url?.trim() ? { address: url.trim() } : {}) })} />
        </SettingsCard>
      </SettingsSection>

      {me && settings.status === "ready" ? (
        <SettingsSection title={t("settings.projects")} info={t("settings.projectsHint")}>
          <SettingsCard>
            <SettingsAction label={t("setup.title")} hint={t("setup.about")} actionLabel={t("setup.open")} onPress={() => open({ setup: "1" })} />
            {projects.isError ? <SettingsRow label={problem(projects.error)} /> : null}
            {projects.data?.projects.length === 0 ? <SettingsRow label={t("settings.noProjects")} /> : null}
            {(projects.data?.projects ?? []).map((project) => (
              <SettingsSelect
                key={project.key}
                label={project.name}
                hint={project.repo_url ?? undefined}
                value={settings.values.projectPaths[pathKey(server, project.key)] ?? ""}
                options={[
                  { label: project.matchedPath ? t("settings.automatic", { path: project.matchedPath }) : t("settings.notFound"), value: "" },
                  ...(projects.data?.local ?? []).map((item) => ({ label: `${item.name} (${item.path})`, value: item.path })),
                ]}
                onValueChange={(path) => {
                  const { [pathKey(server, project.key)]: _, ...others } = settings.values.projectPaths;
                  void save({ projectPaths: path ? { ...others, [pathKey(server, project.key)]: path } : others });
                }}
              />
            ))}
          </SettingsCard>
        </SettingsSection>
      ) : null}

      {settings.status === "ready" ? (
        <SettingsSection title={t("settings.sessions")}>
          <SettingsCard>
            <SettingsSwitch label={t("settings.worktree")} hint={t("settings.worktreeHint")} value={settings.values.startInWorktree} onValueChange={(startInWorktree) => void save({ startInWorktree })} />
            <SettingsInput label={t("settings.prefix")} hint={t("settings.prefixHint")} initialValue={settings.values.promptPrefix} onChangeText={setPrefix} />
            {prefix !== null && prefix !== settings.values.promptPrefix ? <SettingsAction label="" actionLabel={t("settings.savePrefix")} onPress={() => void save({ promptPrefix: prefix })} /> : null}
          </SettingsCard>
        </SettingsSection>
      ) : null}
      {settings.status === "ready" ? (
        <SettingsSection title={t("settings.sidebar")}>
          <SettingsCard>
            <SettingsSwitch label={t("settings.overview")} hint={t("settings.overviewHint")} value={settings.values.sidebarOverview} onValueChange={(sidebarOverview) => void save({ sidebarOverview })} />
          </SettingsCard>
        </SettingsSection>
      ) : null}
      {settings.saveError ? <Text style={styles.danger}>{problem(settings.saveError)}</Text> : null}
      <SettingsSection title={t("guide.title")}>
        <SettingsCard>
          {GUIDE.map((key) => (
            <SettingsRow key={key} label={t(`guide.${key}`)} hint={t(`guide.${key}Hint`)} />
          ))}
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
