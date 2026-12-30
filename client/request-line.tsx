import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import { REQUESTS, type RequestKind } from "../shared/requests";
import { MARK } from "./icon";
import { useStyles } from "./kit";
import { useWords } from "./messages";

export const requestData = z.object({ kind: z.enum(Object.keys(REQUESTS) as [RequestKind, ...RequestKind[]]), text: z.string() });

/** What the plugin asked the session for in the user's name, in a line; all of it on a press. On the user's side, as their messages. */
export function RequestLine({ item, theme, layout }: PluginTimelineItemProps<z.output<typeof requestData>>) {
  const { kind, text } = item.data;
  const styles = useStyles(theme, layout.compact);
  const { t } = useWords();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ alignSelf: "flex-end", maxWidth: "100%", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: theme.colors.surface2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <Icon icon={MARK} size={14} color={theme.colors.foregroundMuted} />
        <Text style={styles.text}>{t(`request.${kind}`)}</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} hitSlop={8} onPress={() => setOpen(!open)}>
          <Text style={[styles.muted, { textDecorationLine: "underline" }]}>{t(open ? "request.hide" : "request.show")}</Text>
        </Pressable>
      </View>
      {open ? (
        <Text selectable style={styles.muted}>
          {text}
        </Text>
      ) : null}
    </View>
  );
}
