import { type PluginTimelineItemProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { z } from "zod";
import { listProjects } from "../shared/contracts";
import { MARK } from "./icon";
import { Button, useStyles } from "./kit";
import { useWords } from "./messages";
import { demote } from "./text";

export const draftData = z.object({ title: z.string(), type: z.string(), project: z.string(), content: z.string(), context: z.string() });

/** A ticket that the session wrote, in place of the tags it was asked for. The message itself stays as it is. */
export function DraftCard({ item, theme, layout, workspaceId }: PluginTimelineItemProps<z.output<typeof draftData>>) {
  const { title, type, project, content, context } = item.data;
  const styles = useStyles(theme, layout.compact);
  const { t, word } = useWords();
  const [open, setOpen] = useState(false);
  const load = useRpc(listProjects);
  const projects = useQuery({ queryKey: ["paseo-issues", "projects"], queryFn: () => load({}), retry: false, staleTime: 300_000 });
  // Without the server its key has to do.
  const place = projects.data?.projects.find(({ key }) => key === project)?.name ?? project;
  const c = theme.colors;
  return (
    <View style={{ gap: 12, padding: layout.compact ? 12 : 16, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon icon={MARK} size={14} color={c.foregroundMuted} />
          <Text style={[styles.muted, { flexShrink: 1 }]}>{[t("create.draft"), place, type && word("type", type)].filter(Boolean).join(" · ")}</Text>
        </View>
        <Text selectable role="heading" style={[styles.title, { fontWeight: "600" }]}>
          {title}
        </Text>
      </View>
      {content ? <Markdown workspace={workspaceId}>{demote(content)}</Markdown> : null}
      {context ? (
        <View style={{ gap: 12, alignItems: "flex-start" }}>
          <Button styles={styles} label={t(open ? "create.hideContext" : "create.showContext")} expanded={open} onPress={() => setOpen(!open)} />
          {open ? (
            <View style={{ alignSelf: "stretch" }}>
              <Markdown workspace={workspaceId}>{demote(context)}</Markdown>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
