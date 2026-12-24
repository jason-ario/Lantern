// Ephemeral rolling relay for a single Lantern process. No recordings or chat in player backups.
import { randomUUID } from 'node:crypto';
const rooms = new Map();
const expire = () => {
  for (const [id, r] of rooms)
    if (r.updated < Date.now() - 25000) rooms.delete(id);
};
setInterval(expire, 5000).unref();
export function configureStreams({
  route,
  requireCreator,
  fail,
  limit,
  listed,
  userById,
  setFollows,
  isAdmin,
  publicRoute,
}) {
  const visible = (r) =>
    r &&
    (!r.game || listed(r.game)) &&
    userById(r.owner)?.creator?.status !== 'suspended';
  function find(id) {
    const r = rooms.get(id);
    if (!visible(r)) fail(404, 'Stream ended');
    return r;
  }
  route(
    'GET',
    '/api/streams',
    ({ user }) =>
      [...rooms.values()]
        .filter(visible)
        .filter((r) => r.seq)
        .map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          game: r.game,
          creator: r.name,
          following: !!user?.followedCreators?.includes(r.owner),
          mine: user?.id === r.owner,
          seq: r.seq,
        })),
    publicRoute,
  );
  route('POST', '/api/streams', ({ user, session, body }) => {
    requireCreator(user, session);
    limit('start:' + user.id, 10, 60000);
    const title = String(body?.title || '')
      .trim()
      .slice(0, 100);
    if (!title) fail(400, 'Name your stream');
    const game = String(body.game || '');
    if (game && listed(game)?.publishedBy !== user.id)
      fail(403, 'Select one of your published games');
    expire();
    for (const r of rooms.values())
      if (r.owner === user.id)
        fail(409, 'Your other stream is still active. End it first.');
    if (rooms.size >= 12) fail(503, 'All broadcast slots are in use');
    const id = randomUUID();
    rooms.set(id, {
      id,
      title,
      game,
      category: String(body.category || 'Game development').slice(0, 40),
      name: user.displayName,
      owner: user.id,
      updated: Date.now(),
      seq: 0,
      segments: [],
      chat: [],
    });
    return { id };
  });
  route('PUT', '/api/streams/:id/follow', ({ params, user, body }) => {
    const room = find(params.id);
    if (user.id === room.owner || typeof body?.enabled !== 'boolean')
      fail(400, 'Select another channel');
    const ids = new Set(user.followedCreators || []);
    if (body.enabled) ids.add(room.owner);
    else ids.delete(room.owner);
    if (ids.size > 1000) fail(400, 'Following limit reached');
    setFollows(user, [...ids]);
    return { following: ids.has(room.owner) };
  });
  route('PUT', '/api/streams/:id', ({ user, session, params, body }) => {
    const r = find(params.id);
    if (r.owner !== user.id) fail(403, 'Only the broadcaster can upload');
    requireCreator(user, session);
    limit('upload:' + user.id, 40, 60000);
    if (
      !['video/webm', 'video/mp4'].includes(body?.type) ||
      typeof body.data !== 'string' ||
      !body.data.length ||
      body.data.length > 1500000 ||
      /[^A-Za-z0-9+/=]/.test(body.data)
    )
      fail(400, 'Invalid segment');
    r.segments.push({ seq: ++r.seq, type: body.type, data: body.data });
    if (r.segments.length > 4) r.segments.shift();
    r.updated = Date.now();
    return { seq: r.seq };
  });
  route(
    'GET',
    '/api/streams/:id',
    ({ params, url }) => {
      const r = find(params.id),
        after = Number(url.searchParams.get('after'));
      const segment = after
        ? r.segments.find((s) => s.seq > after)
        : r.segments.at(-1);
      return { segment, chat: r.chat };
    },
    publicRoute,
  );
  route('POST', '/api/streams/:id/chat', ({ params, user, body }) => {
    const r = find(params.id);
    limit('chat:' + user.id, 12, 30000);
    const text = String(body?.text || '')
      .trim()
      .slice(0, 280);
    if (!text) fail(400, 'Enter a message');
    r.chat.push({ name: user.displayName, text });
    if (r.chat.length > 40) r.chat.shift();
    return { ok: true };
  });
  route('DELETE', '/api/streams/:id', ({ params, user, session }) => {
    const r = rooms.get(params.id);
    if (r && r.owner !== user.id && !isAdmin(session))
      fail(403, 'Cannot end this broadcast');
    rooms.delete(params.id);
    return { ok: true };
  });
}
