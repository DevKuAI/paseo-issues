import { useRpc } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { type Result, archiveWork, mergeWork, pushWork } from "../shared/contracts";
import { Button, Heading, Problem, type Styles } from "./kit";
import { useWords } from "./messages";

const SHOWN = 30;

/** What came out of the ticket on this host, and once it is merged, what is left to do with it. */
export function WorkSection(props: { styles: Styles; target: { server: string; id: number }; work: Result; /** It was accepted without being merged here. */ accepted: boolean; onChanged(): void }) {
  const { styles, work } = props;
  const { t } = useWords();
  const [asking, setAsking] = useState<"merge" | "push" | "archive" | null>(null);
  const { branch, base, files, commits } = work;
  const pushing = work.push?.state === "running";
  return (
    <View style={styles.card}>
      <Heading styles={styles} level={2}>
        {t("work.title")}
      </Heading>
      <Text style={styles.muted}>{work.merged ? t("work.nothing", { branch, base }) : t("work.branch", { branch, base })}</Text>
      {work.uncommitted.length ? <Text style={styles.danger}>{t("work.uncommitted", { count: work.uncommitted.length })}</Text> : null}
      <Lines styles={styles} all={work.uncommitted} show={(path) => path} />
      <Lines styles={styles} all={commits} show={({ id, subject }) => `${id} ${subject}`} />
      <Lines styles={styles} all={files} show={({ path, added, removed }) => `${path}  ${added === null ? t("work.binary") : `+${added} −${removed}`}`} />
      {work.merged ? (
        <>
          {work.unpushed?.length ? <Text style={styles.muted}>{t("work.unpushed", { count: work.unpushed.length, base })}</Text> : null}
          {work.push?.state === "failed" ? <Text style={styles.danger}>{`${t("work.pushFailed")}\n${work.push.text}`}</Text> : null}
          <View style={styles.row}>
            {work.unpushed?.length ? <Button styles={styles} label={pushing ? t("work.pushing") : t("work.push", { base })} disabled={pushing} onPress={() => setAsking("push")} /> : null}
            {work.worktree && !work.uncommitted.length ? <Button styles={styles} label={t("work.archive")} disabled={pushing} onPress={() => setAsking("archive")} /> : null}
          </View>
        </>
      ) : props.accepted ? (
        <>
          <Text style={styles.muted}>{t("work.unmerged", { base })}</Text>
          <View style={styles.row}>
            <Button styles={styles} label={t("work.merge", { base })} onPress={() => setAsking("merge")} />
          </View>
        </>
      ) : null}
      {asking ? <AskModal {...props} what={asking} onClose={() => setAsking(null)} /> : null}
    </View>
  );
}

/** The first few of a list and the rest on request, or `whole` where the user agrees to every one of them. */
function Lines<Item>({ styles, all, show, whole }: { styles: Styles; all: readonly Item[]; show(item: Item): string; whole?: boolean }) {
  const { t } = useWords();
  const [open, setOpen] = useState(false);
  if (!all.length) return null;
  return (
    <View>
      {(whole || open ? all : all.slice(0, SHOWN)).map((item, index) => (
        <Text key={index} style={styles.muted}>
          {show(item)}
        </Text>
      ))}
      {!whole && all.length > SHOWN ? (
        <View style={[styles.row, { paddingTop: 8 }]}>
          <Button styles={styles} expanded={open} label={open ? t("work.less") : t("work.more", { count: all.length })} onPress={() => setOpen(!open)} />
        </View>
      ) : null}
    </View>
  );
}

function AskModal(props: { styles: Styles; target: { server: string; id: number }; work: Result; what: "merge" | "push" | "archive"; onClose(): void; onChanged(): void }) {
  const { styles, target, what } = props;
  // What the user agrees to is what this dialog showed when it opened.
  const [work] = useState(props.work);
  const { branch, base, head, baseHead } = work;
  const commits = work.unpushed ?? [];
  const { t, problem } = useWords();
  const merge = useRpc(mergeWork);
  const push = useRpc(pushWork);
  const archive = useRpc(archiveWork);
  const send = useMutation({
    mutationFn: (): Promise<unknown> => {
      const agreed = { ...target, branch, head, base };
      return what === "push" ? push({ ...agreed, baseHead }) : what === "merge" ? merge(agreed) : archive(agreed);
    },
    onSuccess: props.onClose,
    onSettled: props.onChanged,
  });
  const label = what === "archive" ? t("work.archive") : t(`work.${what}`, { base });
  const about = what === "push" ? t("work.pushAsk", { count: commits.length, base }) : t(`work.${what}Ask`, { branch, base });
  return (
    <Modal title={label} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        <Text style={styles.text}>{about}</Text>
        {what === "push" ? <Lines styles={styles} all={commits} show={({ id, subject }) => `${id} ${subject}`} whole /> : null}
        <Problem styles={styles} text={send.error ? problem(send.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : label} disabled={send.isPending} onPress={() => send.mutate()} />
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
