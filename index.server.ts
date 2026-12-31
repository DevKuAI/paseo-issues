import type { PluginServerContext } from "@getpaseo/plugin/server";
import { ticketApi } from "./server/api";
import { hearTurns, waitWith } from "./server/ask";
import { changed, onChange } from "./server/changes";
import { type Connection, fail, normalizeUrl, readConnection, requireConnection, suggestedUrl, writeConnection } from "./server/connection";
import { dropOldFiles, picturesOf, sendPicture } from "./server/files";
import { askForNote, assign, prepare } from "./server/handover";
import { link, unlink } from "./server/link";
import { begin, poll } from "./server/login";
import { localPath, matchedPath } from "./server/projects";
import { askForReply, forgetReply, replyOf } from "./server/reply";
import { draftFrom, forgetDraft, madeFrom, readDraft } from "./server/new-ticket";
import { ownLabels } from "./server/owned";
import { choices, sessionsOf, submittedBy, ticketOf, type Paseo } from "./server/sessions";
import { apply, askPlan, checkouts, fetchMissing, readPlan } from "./server/setup";
import { checkRead, release, start, take } from "./server/start";
import { ticketTools } from "./server/tools";
import { watch } from "./server/watch";
import { archive, carryOn, merge, pushBase, resultOf } from "./server/work";
import {
  TICKET_LABEL,
  type Me,
  OPEN,
  type Preferences,
  archiveWork,
  assignTicket,
  carryOnTicket,
  commentTicket,
  countTickets,
  applyPlan,
  askForPlan,
  beginLogin,
  confirmTicket,
  createTicket,
  getConnection,
  fetchProjects,
  getDraft,
  getPlan,
  getTicket,
  getWork,
  inScope,
  isWorkOf,
  linkSession,
  listPictures,
  listChoices,
  listProjects,
  listTickets,
  mergeWork,
  moveTicket,
  preferences,
  pollLogin,
  dropDraft,
  dropReply,
  getReply,
  prepareHandover,
  pushWork,
  readFile,
  readSetup,
  saveConnection,
  releaseTicket,
  sortTicket,
  startTicket,
  takeTicket,
  unlinkSession,
  uploadFile,
  uploadPicture,
  watchTickets,
  writeDraft,
  writeHandover,
  writeReply,
} from "./shared/contracts";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const current = async (): Promise<Preferences> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : preferences.schema.parse({});
  };
  const watcher = watch(server);
  waitWith(server.paseo);
  hearTurns(server);
  void dropOldFiles();
  /** The connection, if it is still the one the app took the ticket from: #12 is another ticket elsewhere. */
  const sameServer = async (url: string) => {
    const connection = await requireConnection();
    return connection.url === url ? connection : fail("other_server");
  };

  const connect = async (connection: Connection, me: Me): Promise<Me> => {
    if (me.role === "service") fail("service_token");
    await writeConnection(connection);
    changed();
    // What waits now is known from here on; what comes after is news.
    watcher.look();
    return me;
  };

  server.handle(getConnection, async () => {
    const connection = await readConnection();
    if (!connection) return { url: "", hasToken: false, me: null, error: null, suggestedUrl: await suggestedUrl() };
    try {
      return { url: connection.url, hasToken: true, me: await ticketApi(connection).me(), error: null, suggestedUrl: null };
    } catch (error) {
      return { url: connection.url, hasToken: true, me: null, error: (error as Error).message, suggestedUrl: null };
    }
  });
  server.handle(saveConnection, async (input) => {
    const url = normalizeUrl(input.url);
    const saved = await readConnection();
    // The saved token belongs to the saved server: it is never sent to another.
    const token = input.token?.trim() || (saved?.url === url ? saved.token : fail("token_needed"));
    return { me: await connect({ url, token }, await ticketApi({ url, token }).me()) };
  });
  server.handle(beginLogin, ({ url }) => begin(url));
  server.handle(pollLogin, async () => {
    const allowed = await poll();
    return { me: allowed && (await connect(allowed.connection, allowed.me)) };
  });

  server.handle(watchTickets, (_input, { push, signal }) => onChange(signal, () => void push({})));
  server.handle(listTickets, async ({ closed }) => {
    const connection = await requireConnection();
    const client = ticketApi(connection);
    const [me, { tickets, truncated }] = await Promise.all([client.me(), client.tickets({ status: closed ? [closed] : OPEN })]);
    return { server: connection.url, me, tickets: tickets.sort((a, b) => b.updated_at.localeCompare(a.updated_at)), truncated };
  });
  server.handle(countTickets, async () => {
    const connection = await readConnection();
    if (!connection) return { counts: null };
    const client = ticketApi(connection);
    const [me, { tickets }] = await Promise.all([client.me(), client.tickets({ status: OPEN })]);
    const mine: Record<string, number> = {};
    for (const ticket of tickets) if (inScope(ticket, "mine", me)) mine[ticket.status] = (mine[ticket.status] ?? 0) + 1;
    return { counts: { free: tickets.filter((ticket) => inScope(ticket, "free", me)).length, mine } };
  });
  server.handle(getTicket, async ({ server: url, id }, { paseo }) => {
    const connection = await sameServer(url);
    const client = ticketApi(connection);
    const [ticket, me, { projects }, sessions, { projectPaths }] = await Promise.all([
      client.ticket(id),
      client.me(),
      paseo.projects.list(),
      sessionsOf(paseo, connection.url, id),
      current(),
    ]);
    return { ticket, me, localPath: localPath(url, ticket.project, projectPaths, projects), sessions };
  });
  server.handle(moveTicket, async ({ server: url, id, status, note, public: isPublic, files, agentId, seen, outcome }, { paseo }) => {
    const api = ticketApi(await sameServer(url));
    if (seen !== undefined) checkRead(await api.ticket(id), seen);
    await api.move(id, status, note, isPublic, files, { seen, outcome });
    if (agentId && status === "review") await submittedBy(paseo, url, id, agentId);
    return {};
  });
  server.handle(takeTicket, async ({ server: url, id }) => {
    await take(ticketApi(await sameServer(url)), id);
    return {};
  });
  server.handle(releaseTicket, async ({ server: url, id, updatedAt, outcome }) => {
    await release(ticketApi(await sameServer(url)), id, updatedAt, outcome);
    return {};
  });
  server.handle(sortTicket, async ({ server: url, id, ...set }) => {
    await ticketApi(await sameServer(url)).sort(id, set);
    return {};
  });
  server.handle(commentTicket, async ({ server: url, id, body, public: isPublic, files }) => {
    await ticketApi(await sameServer(url)).comment(id, body, isPublic, files);
    return {};
  });
  server.handle(uploadFile, async ({ server: url, name, data }) => ticketApi(await sameServer(url)).upload(name, Buffer.from(data, "base64")));
  server.handle(readFile, async ({ server: url, id }) => ({ data: (await ticketApi(await sameServer(url)).file(id)).toString("base64") }));
  server.handle(listPictures, async ({ agentId }, { paseo }) => ({ pictures: (await picturesOf(paseo, agentId)).map(({ id, size }) => ({ id, size })) }));
  server.handle(uploadPicture, async ({ server: url, agentId, id }, { paseo }) => sendPicture(paseo, await sameServer(url), agentId, id));

  /** A ticket with the project's folder on this host, for what is done there: none when the work is someone else's, on their computer. */
  const local = async ({ server: url, id }: { server: string; id: number }, paseo: Paseo) => {
    const connection = await sameServer(url);
    const client = ticketApi(connection);
    const [ticket, me, { projects }, { projectPaths }] = await Promise.all([client.ticket(id), client.me(), paseo.projects.list(), current()]);
    return [paseo, connection, ticket, isWorkOf(ticket, me) ? localPath(url, ticket.project, projectPaths, projects) : null] as const;
  };
  server.handle(getWork, async (input, { paseo }) => ({ work: await resultOf(...(await local(input, paseo))) }));
  server.handle(mergeWork, async (input, { paseo }) => {
    await merge(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(pushWork, async (input, { paseo }) => {
    await pushBase(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(archiveWork, async (input, { paseo }) => {
    await archive(...(await local(input, paseo)), input);
    return {};
  });
  server.handle(carryOnTicket, async ({ server: url, id }, { paseo }) => carryOn(paseo, await sameServer(url), id));

  server.handle(createTicket, async ({ server: url, agentId, context, ...input }, { paseo }) => {
    const connection = await sameServer(url);
    const api = ticketApi(connection);
    const { id } = await api.create(input);
    if (agentId) {
      forgetDraft(connection, agentId);
      await madeFrom(paseo, agentId, { server: url, id, title: input.title });
    }
    const contextAdded = !context.trim() || (await api.comment(id, context).then(() => true, () => false));
    return { id, contextAdded };
  });
  server.handle(confirmTicket, async ({ server: url, id, version, confirmation, title, content }) => {
    await ticketApi(await sameServer(url)).confirm(id, version, confirmation, title, content);
    return {};
  });
  server.handle(writeDraft, async ({ server: url, agentId, language }, { paseo }) => {
    await draftFrom(paseo, await sameServer(url), agentId, language);
    return {};
  });
  server.handle(getDraft, async ({ server: url, agentId }, { paseo }) => readDraft(paseo, await sameServer(url), agentId));

  server.handle(dropDraft, async ({ server: url, agentId }) => {
    forgetDraft(await sameServer(url), agentId);
    return {};
  });

  server.handle(linkSession, async ({ server: url, id, agentId }, { paseo }) => {
    await link(paseo, await sameServer(url), id, agentId);
    return {};
  });
  server.handle(unlinkSession, async ({ agentId }, { paseo }) => {
    await unlink(paseo, agentId);
    return {};
  });
  server.handle(writeReply, async ({ server: url, id, agentId }, { paseo }) => {
    await askForReply(paseo, await sameServer(url), id, agentId);
    return {};
  });
  server.handle(getReply, async ({ server: url, id, agentId }) => ({ draft: replyOf(await sameServer(url), id, agentId) }));
  server.handle(dropReply, async ({ server: url, id, agentId }) => {
    forgetReply(await sameServer(url), id, agentId);
    return {};
  });

  server.handle(prepareHandover, async ({ server: url, id }, { paseo }) => prepare(paseo, await sameServer(url), id));
  server.handle(writeHandover, async ({ server: url, id }, { paseo }) => {
    await askForNote(paseo, await sameServer(url), id);
    return {};
  });
  server.handle(assignTicket, async (input, { paseo }) => {
    await assign(input, paseo, await sameServer(input.server));
    return {};
  });

  server.handle(listProjects, async (_input, { paseo }) => {
    const connection = await requireConnection();
    const [remote, { projects }] = await Promise.all([ticketApi(connection).projects(), paseo.projects.list()]);
    return {
      server: connection.url,
      projects: remote.map((project) => ({ ...project, matchedPath: matchedPath(project.repo_url, projects) })),
      local: projects.map((project) => ({ name: project.projectCustomName ?? project.projectDisplayName, path: project.projectRootPath })),
    };
  });
  server.handle(readSetup, async (_input, { paseo }) => {
    const connection = await requireConnection();
    const api = ticketApi(connection);
    const [me, projects, { projects: local }, { projectPaths }] = await Promise.all([api.me(), api.projects(), paseo.projects.list(), current()]);
    const admin = me.role === "admin";
    // Which of them a folder is, an admin sees for those that are switched off too.
    const all = admin ? (await api.setup()).projects : projects;
    return {
      server: connection.url,
      admin,
      projects: projects.map((project) => ({ key: project.key, name: project.name, repoUrl: project.repo_url, path: localPath(connection.url, project, projectPaths, local) })),
      checkouts: await checkouts(paseo, all),
    };
  });
  server.handle(askForPlan, async (input, { paseo }) => askPlan(input, await sameServer(input.server), paseo));
  server.handle(getPlan, async ({ server: url, plan }, { paseo }) => readPlan(await sameServer(url), plan, paseo));
  server.handle(applyPlan, async ({ server: url, ...change }) => {
    await apply(change, await sameServer(url));
    return {};
  });
  server.handle(fetchProjects, async (input, { paseo }) => fetchMissing(input, await sameServer(input.server), paseo));
  server.handle(listChoices, (_input, { paseo }) => choices(paseo));
  server.handle(startTicket, async (input, { paseo }) => start(input, await sameServer(input.server), paseo, await current()));

  server.addHook("agent.open.before", async ({ request }) => {
    const [connection, labels] = await Promise.all([readConnection(), ownLabels(request.agentId, request.labels)]);
    if (!connection || !labels || ticketOf(labels, connection.url) === null) return;
    return { ...request, tools: [...request.tools, ...ticketTools(labels[TICKET_LABEL])] };
  });

  return watcher.stop;
}
