import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { MAX_FILES, MAX_FILE_BYTES, type TicketFile, getConnection, listPictures, readFile, uploadFile, uploadPicture } from "../shared/contracts";
import { type Attached, type Chosen, attachedOf } from "./drafts";
import { useKept } from "./kept";
import { Button, IconButton, Problem, type Styles } from "./kit";
import { useWords } from "./messages";
import { fileSize } from "./text";
import { type Picked, hasFiles, listen, pick, read, save } from "./web";

const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.pdf,.xlsx,.xls,.docx,.doc,.csv,.txt,.log,.json,.zip";
/** Apart from the tickets', which are read again at every change: a file stays as it is. */
const keyOf = (server: string, id: number) => ["paseo-issues-file", server, id];
const isPicture = ({ type }: TicketFile) => type.startsWith("image/");
const uriOf = (file: TicketFile, data: string) => `data:${file.type};base64,${data}`;

function useContent(server: string, file: TicketFile, enabled: boolean) {
  const load = useRpc(readFile);
  return useQuery({ queryKey: keyOf(server, file.id), queryFn: () => load({ server, id: file.id }), enabled, staleTime: Infinity, retry: false });
}

/** A file in a list: a picture as such, the others by their kind. */
function Tile({ styles, server, file, onPress, children }: { styles: Styles; server: string; file: TicketFile; onPress?: () => void; children?: ReactNode }) {
  const { t } = useWords();
  const picture = isPicture(file);
  const { data, error } = useContent(server, file, picture);
  return (
    <View style={styles.attachment}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t(picture ? "files.open" : "files.save")} ${file.name}`} disabled={!onPress} onPress={onPress} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.preview, hovered && onPress && styles.hover]}>
        {picture && data ? <Image source={{ uri: uriOf(file, data.data) }} accessibilityLabel={file.name} resizeMode="contain" style={styles.picture} /> : <Icon name={picture ? (error ? "ImageOff" : "Image") : "FileText"} size={24} color={styles.colors.muted} />}
      </Pressable>
      <Text style={styles.small} numberOfLines={1}>
        {file.name}
      </Text>
      <Text style={styles.muted}>{fileSize(file.size)}</Text>
      {children}
    </View>
  );
}

/** The files that came with a ticket or an entry of its history. A phone shows the pictures; the others are saved on a computer. */
export function Files({ styles, server, files }: { styles: Styles; server: string; files: readonly TicketFile[] }) {
  const { t, problem } = useWords();
  const [shown, setShown] = useState<TicketFile | null>(null);
  const load = useRpc(readFile);
  const queries = useQueryClient();
  const download = useMutation({
    mutationFn: async (file: TicketFile) => save(file.name, (await queries.fetchQuery({ queryKey: keyOf(server, file.id), queryFn: () => load({ server, id: file.id }), staleTime: Infinity })).data),
  });
  if (!files.length) return null;
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.attachments}>
        {files.map((file) => (
          <Tile key={file.id} styles={styles} server={server} file={file} onPress={isPicture(file) ? () => setShown(file) : hasFiles && !download.isPending ? () => download.mutate(file) : undefined} />
        ))}
      </View>
      {hasFiles || files.every(isPicture) ? null : <Text style={styles.muted}>{t("files.onComputer")}</Text>}
      <Problem styles={styles} text={download.error ? problem(download.error) : null} />
      {shown ? <Viewer styles={styles} server={server} file={shown} onSave={hasFiles ? () => download.mutate(shown) : undefined} onClose={() => setShown(null)} /> : null}
    </View>
  );
}

function Viewer({ styles, server, file, onSave, onClose }: { styles: Styles; server: string; file: TicketFile; onSave?: () => void; onClose(): void }) {
  const { t, problem } = useWords();
  const { data, error, isFetching, refetch } = useContent(server, file, true);
  const uri = data ? uriOf(file, data.data) : null;
  const [ratio, setRatio] = useState(1);
  useEffect(() => {
    if (uri) Image.getSize(uri, (width, height) => setRatio(width / height || 1), () => undefined);
  }, [uri]);
  return (
    <Modal title={file.name} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        {uri ? <Image source={{ uri }} accessibilityLabel={file.name} resizeMode="contain" style={{ width: "100%", aspectRatio: ratio }} /> : error ? null : <Text style={styles.muted}>{t("loading")}</Text>}
        <Problem styles={styles} text={error ? problem(error) : null} />
        <View style={styles.row}>
          {error ? <Button styles={styles} label={t("retry")} disabled={isFetching} onPress={() => void refetch()} /> : null}
          {data && onSave ? <Button styles={styles} label={t("files.save")} onPress={onSave} /> : null}
        </View>
      </Modal.Content>
    </Modal>
  );
}

type Source = { name: string; size: number; send(): Promise<Chosen> };

/**
 * The files that go with what a dialog sends. They are uploaded as they are chosen, and kept with its draft.
 * With `session` the pictures that the user sent to it come along from the start, so that nothing of what
 * was shown there is missing; one that was removed is on offer again. Nothing is sent while `busy`, and
 * nothing changes while `locked`: what is being sent has its files already.
 */
export function useFiles(styles: Styles, server: string, draftKey: string, { session, locked = false }: { session?: string; locked?: boolean } = {}): { ids: number[]; busy: boolean; field: ReactNode } {
  const { t, problem } = useWords();
  const connect = useRpc(getConnection);
  // Asked anew each time: another client of this daemon may have signed in as someone else.
  const connection = useQuery({ queryKey: ["paseo-issues", "account"], queryFn: () => connect({}), refetchInterval: ({ state }) => (state.data?.me && state.status !== "error" ? false : 3_000), retry: false });
  // One that failed leaves the last answer, which may be of someone else.
  const me = connection.isFetchedAfterMount && !connection.isError ? connection.data?.me : undefined;
  const owner = me ? `${connection.data?.url}#${me.id}` : "";
  const [kept, setKept] = useKept<Attached | null>(`${draftKey}files`, null);
  const { files, pictured } = attachedOf(kept, owner);
  const change = (next: (now: Attached) => Partial<Attached>) => setKept((now) => ({ ...attachedOf(now, owner), ...next(attachedOf(now, owner)) }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useRpc(uploadFile);
  const sendPicture = useRpc(uploadPicture);
  const list = useRpc(listPictures);
  const queries = useQueryClient();
  const shown = useQuery({ queryKey: ["paseo-issues", "pictures", session], queryFn: () => list({ agentId: session ?? "" }), enabled: hasFiles && Boolean(session), retry: false });
  const known = shown.isFetchedAfterMount && !shown.isFetching;
  const pictures = known ? (shown.data?.pictures ?? []) : [];
  // Not before it is known whose the files are, and what the session has: neither may be missed without a word.
  const busy = sending || !owner || (hasFiles && Boolean(session) && !pictured && !known);
  const view = useRef<View>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);

  const add = async (sources: readonly Source[]) => {
    if (!sources.length || locked) return;
    if (sending) return setError(t("files.wait"));
    if (!owner) return;
    const room = MAX_FILES - files.length;
    const problems = sources.length > room ? [t("files.tooMany", { max: MAX_FILES })] : [];
    setSending(true);
    setError(null);
    for (const source of sources.slice(0, room)) {
      // Closed in the meantime, the draft may be gone: it must not come back with a file.
      if (!open.current) return;
      try {
        if (source.size > MAX_FILE_BYTES) throw new Error(t("files.tooBig", { name: source.name, max: MAX_FILE_BYTES / 1024 / 1024 }));
        const file = await source.send();
        if (!open.current) return;
        change((now) => ({ files: [...now.files, file] }));
      } catch (failure) {
        problems.push(problem(failure));
      }
    }
    if (!open.current) return;
    setSending(false);
    setError(problems.join(" ") || null);
  };
  const take = (picked: readonly Picked[]) =>
    void add(
      picked.map((one) => ({
        name: one.name,
        size: one.size,
        send: async () => {
          const data = await read(one);
          const file = await send({ server, name: one.name || "file", data });
          queries.setQueryData(keyOf(server, file.id), { data });
          return file;
        },
      })),
    );
  const now = useRef(take);
  now.current = take;
  useEffect(() => listen(view.current, (picked) => now.current(picked)), []);

  const full = files.length >= MAX_FILES;
  const offered = pictures.filter(({ id }) => !files.some(({ picture }) => picture === id)).slice(0, MAX_FILES - files.length);
  // As they were sent, the first one first.
  const fromSession = () => void add([...offered].reverse().map(({ id, size }) => ({ name: "", size, send: async () => ({ ...(await sendPicture({ server, agentId: session ?? "", id })), picture: id }) })));
  // Once, with what the session has now.
  const bring = useRef(() => {});
  bring.current = () => {
    change(() => ({ pictured: true }));
    fromSession();
  };
  const wanted = Boolean(session) && known && !shown.isError && !pictured && !busy && !locked;
  useEffect(() => {
    if (wanted) bring.current();
  }, [wanted]);
  const field =
    hasFiles || files.length || (connection.isFetchedAfterMount && !me) ? (
      <View ref={view} style={{ gap: 4 }}>
        <Text style={styles.muted}>{t("files.label")}</Text>
        {files.length ? (
          <View style={styles.attachments}>
            {files.map((file) => (
              <Tile key={file.id} styles={styles} server={server} file={file}>
                <IconButton styles={styles} showLabel icon="X" label={t("files.remove")} about={file.name} disabled={busy || locked} onPress={() => change((now) => ({ files: now.files.filter(({ id }) => id !== file.id) }))} />
              </Tile>
            ))}
          </View>
        ) : null}
        <View style={styles.row}>
          {hasFiles ? <Button styles={styles} label={t(sending ? "files.sending" : "files.pick")} disabled={busy || full || locked} onPress={() => pick(ACCEPT, take)} /> : null}
          {offered.length ? <Button styles={styles} label={t("files.fromSession", { count: offered.length })} disabled={busy || locked} onPress={fromSession} /> : null}
        </View>
        {hasFiles ? <Text style={styles.muted}>{t("files.hint", { max: MAX_FILES, size: MAX_FILE_BYTES / 1024 / 1024 })}</Text> : null}
        {pictures.length > MAX_FILES ? <Text style={styles.muted}>{t("files.someOfSession", { total: pictures.length, max: MAX_FILES })}</Text> : null}
        {shown.isError && !pictured ? (
          <View style={styles.row}>
            <Text style={styles.danger}>{t("files.noPictures")}</Text>
            <Button styles={styles} label={t("retry")} disabled={shown.isFetching} onPress={() => void shown.refetch()} />
          </View>
        ) : null}
        <Problem styles={styles} text={error ?? (connection.isFetchedAfterMount && !me ? problem(connection.error ?? new Error(connection.data?.error ?? "not_connected")) : null)} />
      </View>
    ) : null;
  return { ids: files.map(({ id }) => id), busy, field };
}
