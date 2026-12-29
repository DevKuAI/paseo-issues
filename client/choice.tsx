import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Choice, listChoices, preferences } from "../shared/contracts";
import { Button, Options, type Styles, webOnly } from "./kit";
import { useWords } from "./messages";

/** What a session runs with: one of the host's agent profiles, or a plain model. The last one used is offered first. */
export function useChoice(styles: Styles): { fields: ReactNode; choice: Choice | undefined; none: boolean; missing: boolean; need(): void; remember(): void } {
  const { t, problem } = useWords();
  const settings = useSettings(preferences);
  const load = useRpc(listChoices);
  const choices = useQuery({ queryKey: ["paseo-issues", "choices"], queryFn: () => load({}), staleTime: 60_000, retry: false });
  const [picked, setPicked] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const first = useRef<View>(null);
  /** The list of models is long: it is open only while the user picks from it. */
  const [listing, setListing] = useState(false);

  const { profiles = [], models = [] } = choices.data ?? {};
  const all = [...profiles, ...models];
  const choice = all.find((item) => item.id === (picked ?? (settings.status === "ready" ? settings.values.lastChoice : undefined)));
  const model = models.find((item) => item.id === choice?.id);
  const pick = (id: string) => {
    setPicked(id);
    setMissing(false);
  };
  const fields = (
    <>
      {choices.isPending ? <Text style={styles.muted}>{t("loading")}</Text> : null}
      {choices.isError || (choices.data && !all.length) ? (
        <View style={styles.row}>
          <Text style={[styles.danger, styles.grow]}>{choices.isError ? problem(choices.error) : t("start.nothing")}</Text>
          <Button styles={styles} label={t("retry")} disabled={choices.isFetching} onPress={() => void choices.refetch()} />
        </View>
      ) : null}
      {profiles.length ? (
        <View role="group" aria-label={t("start.profile")} style={{ gap: 8 }}>
          <Text style={styles.muted}>{t("start.profile")}</Text>
          {profiles.map((item, index) => {
            const active = item.id === choice?.id;
            return (
              <Pressable
                key={item.id}
                ref={index ? undefined : first}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                {...webOnly({ "aria-pressed": active })}
                onPress={() => pick(item.id)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, hovered && styles.hover, active && styles.optionActive]}
              >
                <Text style={[styles.title, active && styles.chipActiveText]}>{item.label}</Text>
                {item.notes ? (
                  // The chosen one shows its notes in full.
                  <Text style={styles.muted} numberOfLines={active ? undefined : 2}>
                    {item.notes}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {models.length ? (
        <View style={{ gap: 8 }}>
          {profiles.length || model ? (
            <View style={styles.row}>
              <Button styles={styles} label={listing ? t("start.hideModels") : model ? t("start.modelIs", { name: model.label }) : t("start.otherModel")} onPress={() => setListing(!listing)} />
            </View>
          ) : null}
          {listing || (!profiles.length && !model) ? (
            <Options
              styles={styles}
              label={t("start.model")}
              firstRef={profiles.length ? undefined : first}
              value={choice?.id ?? null}
              options={models.map(({ id, label }) => ({ value: id, label }))}
              onChange={(id) => {
                pick(id);
                setListing(false);
              }}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
  return {
    fields,
    choice,
    none: !all.length,
    missing,
    need: () => {
      setMissing(true);
      first.current?.focus();
    },
    remember: () => {
      if (settings.status === "ready" && choice && choice.id !== settings.values.lastChoice) void settings.save({ ...settings.values, lastChoice: choice.id }, settings.revision);
    },
  };
}
