import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useMemo } from "react";
import { Pressable, Text, View } from "react-native";

type Theme = PluginScreenProps["theme"];

export function useStyles(theme: Theme, compact: boolean) {
  return useMemo(() => {
    const c = theme.colors;
    const base = theme.fontSize?.base ?? 14;
    const sm = theme.fontSize?.sm ?? 12;
    const text = { color: c.foreground, fontSize: base, lineHeight: Math.round(base * 1.5) } as const;
    const small = { fontSize: sm, lineHeight: Math.round(sm * 1.5) } as const;
    const pad = compact ? 12 : 20;
    const field = { color: c.foreground, fontSize: base, borderWidth: 1, borderColor: c.foregroundMuted, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: c.surface1 } as const;
    return {
      screen: { flex: 1, backgroundColor: c.surface0 },
      bar: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingHorizontal: pad, paddingVertical: 12 },
      grow: { flex: 1, minWidth: 0 },
      page: { padding: pad, gap: 20, maxWidth: 860, width: "100%", alignSelf: "center" },
      section: { gap: 8 },
      row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
      item: { paddingHorizontal: pad, paddingVertical: 12, gap: 4, borderTopWidth: 1, borderTopColor: c.border },
      event: { gap: 4, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.border },
      hover: { backgroundColor: c.surface1 },
      heading: { color: c.foreground, fontSize: theme.fontSize?.xl ?? 20, fontWeight: "600" },
      title: { ...text, fontWeight: "500" },
      text,
      muted: { color: c.foregroundMuted, ...small },
      danger: { color: c.statusDanger, ...small },
      empty: { color: c.foregroundMuted, fontSize: base, textAlign: "center", padding: 32 },
      button: { minHeight: compact ? 40 : 32, justifyContent: "center", paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: c.border },
      buttonActive: { backgroundColor: c.surface2, borderColor: c.foregroundMuted },
      buttonPrimary: { backgroundColor: c.foreground, borderColor: c.foreground },
      buttonText: { color: c.foreground, fontSize: base },
      buttonPrimaryText: { color: c.surface0, fontSize: base, fontWeight: "500" },
      buttonDangerText: { color: c.statusDanger, fontSize: base },
      disabled: { opacity: 0.5 },
      line: field,
      input: { ...field, minHeight: 110, textAlignVertical: "top" },
      placeholder: c.foregroundMuted,
    } as const;
  }, [theme, compact]);
}
export type Styles = ReturnType<typeof useStyles>;

export function Button(props: { styles: Styles; label: string; onPress(): void; kind?: "primary" | "danger"; active?: boolean; disabled?: boolean }) {
  const { styles, kind } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled, selected: props.active }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.button, props.active && styles.buttonActive, kind === "primary" && styles.buttonPrimary, props.disabled && styles.disabled]}
    >
      <Text style={kind === "primary" ? styles.buttonPrimaryText : kind === "danger" ? styles.buttonDangerText : styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
}

export function NoteInput(props: { styles: Styles; label: string; value: string; onChange(value: string): void; hint?: ReactNode; autoFocus?: boolean; disabled?: boolean }) {
  const { styles } = props;
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.muted}>{props.label}</Text>
      <TextInput accessibilityLabel={props.label} style={styles.input} value={props.value} onChangeText={props.onChange} multiline autoFocus={props.autoFocus} editable={!props.disabled} />
      {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
    </View>
  );
}

/** "12-29 09:05" in the device's time zone. */
export function shortTime(iso: string): string {
  const date = new Date(iso);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
