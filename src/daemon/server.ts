import { randomBytes } from 'node:crypto';
import { createServer, type ServerResponse, type IncomingMessage, type Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import {
  isObject,
  REQUIRED_CAPABILITIES,
  validatePublication,
  type Card,
  type DaemonInfo,
  type Publication,
  type Snapshot,
  type State,
  type SummaryItem,
} from '../protocol.ts';
import { renderCard, renderInbox } from '../web/pages.ts';
import { hostCsp } from '../web/sandbox.ts';
import { atomicWrite, openStore, payload, readJson, stateHome } from './store.ts';
import { Conflict } from './task.ts';

export function sortLanAddresses(addresses: string[]): string[] {
  const rank = (ip: string) => {
    if (/^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 0;
    if (/^198\.(18|19)\./.test(ip)) return 2;
    if (/^169\.254\./.test(ip)) return 3;
    return 1;
  };
  return [...new Set(addresses)].sort((a, b) => rank(a) - rank(b));
}

export function currentLanAddresses(bindHost: string): string[] {
  return sortLanAddresses(
    Object.values(networkInterfaces()).flat()
      .filter(n => n && !n.internal && n.family === 'IPv4' && ['0.0.0.0', '::', n.address].includes(bindHost))
      .map(n => n!.address),
  );
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
}

async function body(req: IncomingMessage): Promise<State> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2 ** 20) throw new RangeError();
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  if (!isObject(data)) throw new SyntaxError();
  return data;
}

function emit(res: ServerResponse, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function toSummaryItem(card: Card): SummaryItem {
  const { uid, cardId, title, kind, status, updatedAt } = card;
  return { uid, cardId, title, kind, status, updatedAt };
}

function deliver(res: ServerResponse, snapshot: Snapshot) {
  emit(res, 'card.committed', payload(snapshot));
}

function listen(server: Server, host: string, port: number) {
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address();
      if (address && typeof address !== 'string') resolve(address.port);
    });
  });
}

export async function startServer() {
  const home = stateHome();
  const configPath = join(home, 'config.json');
  const config = readJson<{ preferredPort?: number; bindHost?: string }>(configPath);
  const bindHost = process.env.PI_UI_HUB_HOST || config?.bindHost || '0.0.0.0';
  const pinned = process.env.PI_UI_HUB_PORT;
  const preferredPort = Number(pinned ?? config?.preferredPort ?? 4319);
  const localIPCKey = randomBytes(32).toString('hex');
  const store = openStore(home);
  const streams = new Map<ServerResponse, string | undefined>();

  function subscribe(res: ServerResponse, sessionId?: string) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    streams.set(res, sessionId);
    res.on('close', () => streams.delete(res));
    if (sessionId) {
      emit(res, 'session.summary', store.summary(sessionId));
      for (const snapshot of store.pending.values()) {
        if (snapshot.sessionId === sessionId) deliver(res, snapshot);
      }
    }
  }

  const capabilities = [...REQUIRED_CAPABILITIES];

  function invalidate() {
    for (const [res, owner] of streams) if (!owner) emit(res, 'inbox.changed', {});
  }

  function changed(sessionId: string, snapshot?: Snapshot, readCard?: Card, closedUid?: string) {
    invalidate();
    const summary = store.summary(sessionId);
    for (const [res, owner] of streams) {
      if (owner === sessionId) {
        if (closedUid) emit(res, 'card.closed', { uid: closedUid });
        if (readCard) emit(res, 'card.read', toSummaryItem(readCard));
        emit(res, 'session.summary', summary);
        if (snapshot) deliver(res, snapshot);
      }
    }
    return summary;
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const { pathname: path, searchParams: query } = new URL(req.url!, 'http://localhost');
    const get = req.method === 'GET';
    const post = req.method === 'POST';
    const session = /^\/api\/sessions\/([^/]+)\/(events|summary|task)$/.exec(path);
    const ack = /^\/api\/commits\/([^/]+)\/ack$/.exec(path);
    if (path === '/api/cards' || session || ack) {
      if (req.headers['x-pi-local-key'] !== localIPCKey) return json(res, { error: 'Unauthorized' }, 401);
    }
    if (get && path === '/api/health') {
      return json(res, { version: 1, capabilities, pid: process.pid, startedAt: info.startedAt });
    }
    if (get && path === '/api/public/events') return subscribe(res);
    if ((get || post) && session?.[2] === 'task') {
      const id = decodeURIComponent(session[1]);
      const input = post ? await body(req) : undefined;
      let task;
      try { task = input ? store.task(id, input) : store.tasks.get(id); }
      catch (error) {
        if (error instanceof SyntaxError) return json(res, { error: error.message }, 400);
        throw error;
      }
      if (post) invalidate();
      return json(res, { task: task ?? null });
    }
    if (get && session) {
      const id = decodeURIComponent(session[1]);
      return session[2] === 'events' ? subscribe(res, id) : json(res, store.summary(id));
    }
    if (post && ack) {
      if (store.ack(ack[1])) invalidate();
      return json(res, { status: 'delivered' });
    }
    if (post && path === '/api/cards') {
      const data = await body(req) as unknown as Publication;
      try { validatePublication(data); } catch (error) { return json(res, { error: (error as Error).message }, 400); }
      const card = store.publish(data);
      if (!card) return json(res, { error: 'Unknown card' }, 404);
      const summary = changed(card.sessionId, undefined, undefined, data.action === 'close' ? card.uid : undefined);
      return json(res, { uid: card.uid, status: data.action === 'close' ? 'closed' : 'published', summary });
    }
    const archive = /^\/api\/(cards|sessions)\/([^/]+)\/(archive|restore)$/.exec(path);
    if (post && archive) {
      if (req.headers.origin !== `http://${req.headers.host}`) return json(res, { error: 'Same origin required' }, 403);
      const { revision } = await body(req);
      const id = decodeURIComponent(archive[2]);
      const current = archive[1] === 'cards' ? store.cards.get(id) : store.tasks.get(id);
      if (!current) return json(res, { error: 'Not found' }, 404);
      if (revision !== current.revision) throw new Conflict('Revision changed. Reload to review it.');
      const archived = archive[3] === 'archive';
      const updated = 'uid' in current ? store.archive(current, archived) : store.archiveSession(current, archived);
      invalidate();
      return json(res, { archived, revision: updated.revision });
    }
    const action = /^\/api\/cards\/([^/]+)\/(read|commit)$/.exec(path);
    if (post && action) {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
        return json(res, { error: 'Cross-origin submission' }, 403);
      }
      const data = await body(req);
      const card = store.cards.get(action[1]);
      if (!card) return json(res, { error: 'Unknown card' }, 404);
      if (data.revision !== undefined && data.revision !== card.revision) {
        return json(res, { error: 'This card changed. Reload to review it.' }, 409);
      }
      if (action[2] === 'read') {
        if (card.kind !== 'brief') return json(res, { error: 'Decision requires commit or dismissal' }, 409);
        const updated = store.markRead(card);
        if (updated) changed(card.sessionId, undefined, updated);
        return json(res, { status: 'read' });
      }
      if (!['pending', 'unread', 'read'].includes(card.status)) return json(res, { error: 'Card already resolved' }, 409);
      const { action: choice = 'commit', committedState = {}, note = '' } = data;
      if ((choice !== 'commit' && choice !== 'dismiss') || !isObject(committedState) || typeof note !== 'string') {
        return json(res, { error: 'Invalid submission' }, 400);
      }
      const snapshot = store.commit(card, choice, committedState, note);
      changed(card.sessionId, snapshot);
      return json(res, { commitId: snapshot.commitId, commitSeq: snapshot.commitSeq, deliveryStatus: snapshot.deliveryStatus,
        message: `Queued for delivery to ${card.sessionName || card.sessionId}.` });
    }
    const openMatch = /^\/open\/([^/]+)$/.exec(path);
    if (get && openMatch) {
      const openUid = decodeURIComponent(openMatch[1]);
      const openCard = store.cards.get(openUid);
      if (!openCard) return json(res, { error: 'Not found' }, 404);
      const purpose = `${req.headers.purpose ?? ''} ${req.headers['sec-purpose'] ?? ''} ${req.headers['x-moz'] ?? ''}`.toLowerCase();
      const isPrefetch = purpose.includes('prefetch') || purpose.includes('prerender');
      if (!isPrefetch && openCard.kind === 'brief' && openCard.status === 'unread') {
        const updated = store.markRead(openCard);
        if (updated) changed(openCard.sessionId, undefined, updated);
      }
      res.writeHead(302, { Location: `/cards/${encodeURIComponent(openCard.uid)}` }).end();
      return;
    }
    const uid = /^\/cards\/([^/]+)$/.exec(path)?.[1];
    const detail = get && uid ? store.detail(decodeURIComponent(uid), query.get('revision') ?? undefined, query.get('panel') === 'roadmap') : undefined;
    if (get && (path === '/' || detail)) {
      const lanAddresses = currentLanAddresses(bindHost);
      res.setHeader('Content-Security-Policy', hostCsp(lanAddresses));
      const html = detail ? renderCard(detail.card, detail, query, lanAddresses) : renderInbox(store.list(), [...store.tasks.values()], query);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      return;
    }
    json(res, { error: 'Not found' }, 404);
  }

  function handler(req: IncomingMessage, res: ServerResponse) {
    route(req, res).catch(error => {
      if (res.headersSent) return res.destroy();
      if (error instanceof Conflict) return json(res, { error: error.message }, 409);
      if (error instanceof SyntaxError || error instanceof URIError) return json(res, { error: 'Invalid request' }, 400);
      if (error instanceof RangeError) return json(res, { error: 'Payload too large' }, 413);
      json(res, { error: 'Unable to process request' }, 500);
    });
  }

  const servers = [createServer(handler)];
  const heartbeat = setInterval(() => {
    for (const res of streams.keys()) res.write(': keepalive\n\n');
  }, 15000).unref();
  async function stop() {
    clearInterval(heartbeat);
    await Promise.all(servers.map(server => new Promise<void>(resolve => {
      server.close(() => resolve());
      server.closeAllConnections();
    })));
  }

  let info: DaemonInfo;
  try {
    const port = await listen(servers[0], bindHost, preferredPort).catch(error => {
      if (pinned !== undefined || error.code !== 'EADDRINUSE') throw error;
      return listen(servers[0], bindHost, 0);
    });
    if (!['0.0.0.0', '127.0.0.1', '::'].includes(bindHost) && servers[0].address() &&
        (servers[0].address() as { address: string }).address !== '127.0.0.1') {
      const local = createServer(handler);
      servers.push(local);
      await listen(local, '127.0.0.1', port);
    }
    const lanAddresses = currentLanAddresses(bindHost);
    const lanUrls = lanAddresses.map(address => `http://${address}:${port}`);
    info = { version: 1, capabilities, pid: process.pid, bindHost, port, localUrl: `http://127.0.0.1:${port}`, lanUrls,
      localIPCKey, startedAt: new Date().toISOString() };
    atomicWrite(configPath, {
      preferredPort: pinned === undefined ? port : config?.preferredPort ?? 4319,
      bindHost: config?.bindHost ?? bindHost,
    });
    atomicWrite(join(home, 'daemon.json'), info);
    return { info, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
