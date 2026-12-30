import { useAgent } from "@getpaseo/plugin/client";

/** Whether a session can be asked for something now, is at work, or stands still until the user allows it something. */
export function useSession(agentId: string): "free" | "busy" | "permission" {
  const state = useAgent(agentId, (agent) => (agent.pendingPermissions?.length ? "permission" : agent.status));
  return state === "permission" ? state : state === "running" || state === "initializing" ? "busy" : "free";
}
