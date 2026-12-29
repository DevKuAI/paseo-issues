import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { beginLogin, getConnection, pollLogin } from "../shared/contracts";
import { Button, Field, Heading, Problem, type Styles } from "./kit";
import { useWords } from "./messages";

const EVERY_MS = 3_000;

/** Signs this computer in: it shows a code, which the user types into the ticket server's page, so that no token is copied by hand. */
export function Login(props: { styles: Styles; /** Typed elsewhere already. */ address?: string; /** Whether a code is out, for the page to stay until it was answered. */ onWaiting(waiting: boolean): void; onDone(): void; openSettings(): void }) {
  const { styles, onDone, onWaiting } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  const queries = useQueryClient();
  const read = useRpc(getConnection);
  const connection = useQuery({ queryKey: ["paseo-issues", "connection"], queryFn: () => read({}), retry: false });
  const [typed, setTyped] = useState<string | null>(null);
  const url = typed ?? (props.address || connection.data?.url || connection.data?.suggestedUrl || "");
  const begin = useRpc(beginLogin);
  const start = useMutation({ mutationFn: () => begin({ url }), onSuccess: ({ code }) => void copyText(code).catch(() => undefined) });
  const poll = useRpc(pollLogin);
  // A lost connection does not end it, a refusal does.
  const refused = (error: unknown) => (error ? problem(error) !== t("error.unreachable") : false);
  const waiting = useQuery({
    // Apart from the others, which are read again as soon as the daemon is signed in: that would drop this answer.
    queryKey: ["paseo-issues-login", start.data?.code],
    queryFn: () => poll({}),
    enabled: start.data !== undefined,
    refetchInterval: ({ state }) => (state.data?.me || refused(state.error) ? false : EVERY_MS),
    gcTime: 0,
    retry: false,
  });
  const name = waiting.data?.me?.name;
  const out = start.data !== undefined && !refused(waiting.error);
  useEffect(() => onWaiting(out), [out, onWaiting]);
  useEffect(() => {
    if (!name) return;
    toast.show(t("settings.connected", { name }), { variant: "success" });
    // Nothing read from the last server or account stays.
    void queries.resetQueries({ queryKey: ["paseo-issues"] });
    onDone();
  }, [name]);
  return (
    <View style={styles.welcome}>
      <Heading styles={styles} level={1}>
        {t("welcome.title")}
      </Heading>
      <Text style={styles.text}>{t("welcome.text")}</Text>
      {start.data && out ? (
        <>
          <Text style={styles.text}>{t("login.type")}</Text>
          <Text selectable accessibilityLabel={start.data.code} style={styles.code}>
            {start.data.code}
          </Text>
          <View style={styles.row}>
            <ExternalLink href={start.data.page} accessibilityLabel={t("login.open")}>
              <Text style={styles.title}>{t("login.open")}</Text>
            </ExternalLink>
            <Button styles={styles} label={t("cancel")} onPress={() => start.reset()} />
          </View>
          <Text role="status" style={styles.muted}>
            {t("login.waiting")}
          </Text>
        </>
      ) : (
        <>
          <Field styles={styles} single label={t("settings.url")} value={url} onChange={setTyped} placeholder="https://issues.example.com" hint={connection.data?.suggestedUrl && url === connection.data.suggestedUrl ? t("login.suggested") : t("settings.urlHint")} />
          <Problem styles={styles} text={start.error ? problem(start.error) : waiting.error ? problem(waiting.error) : null} />
          <View style={styles.row}>
            <Button styles={styles} kind="primary" label={start.isPending ? t("login.starting") : t("login.start")} disabled={start.isPending || !url.trim()} onPress={() => start.mutate()} />
            <Button styles={styles} label={t("login.token")} onPress={props.openSettings} />
          </View>
        </>
      )}
    </View>
  );
}
