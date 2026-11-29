const { isValidSessionId, getDeviceRoom } = require('../utils/common');
const { getSessionDir, packAuthSnapshot } = require('../utils/authFiles');
const { verifyDeviceAuth } = require('../security/deviceAuth');

function getDeviceRoomSize(io, sessionId) {
  if (!io) return 0;
  const room = io.sockets.adapter.rooms.get(getDeviceRoom(sessionId));
  return room ? room.size : 0;
}

function emitToDevice(io, sessionId, event, data) {
  if (!io || !isValidSessionId(sessionId)) return;
  io.to(getDeviceRoom(sessionId)).emit(event, data);
}

function joinExclusiveDeviceRoom(socket, sessionId) {
  if (!socket || !isValidSessionId(sessionId)) return;
  const targetRoom = getDeviceRoom(sessionId);
  for (const r of socket.rooms) {
    if (r.startsWith('device:') && r !== targetRoom) {
      socket.leave(r);
    }
  }
  socket.join(targetRoom);
  if (socket.data) {
    socket.data.boundSessionId = sessionId;
  }
}

function verifyDeviceOwner(socket, sessionId, deviceToken) {
  const res = verifyDeviceAuth(socket, sessionId, deviceToken);
  if (!res.ok) {
    socket?.emit?.('session-error', { message: res.error || 'Akses ditolak.' });
    return null;
  }
  return res.tokenHash;
}

function emitAuthSnapshotNow(io, sessionId, session) {
  if (!io || !isValidSessionId(sessionId)) return false;
  if (session?.authSyncTimer) {
    clearTimeout(session.authSyncTimer);
    session.authSyncTimer = null;
  }
  try {
    const authDir = getSessionDir(sessionId);
    const snapshot = packAuthSnapshot(authDir);
    if (snapshot && getDeviceRoomSize(io, sessionId) > 0) {
      emitToDevice(io, sessionId, 'auth-snapshot-sync', {
        sessionId,
        accountJid: session?.accountJid || '',
        snapshot,
        registered: true,
        updatedAt: Date.now()
      });
      return true;
    }
  } catch (_) {}
  return false;
}

function scheduleAuthSnapshotSync(io, sessionId, session, debounceMs = 800) {
  if (!io || !session || !isValidSessionId(sessionId)) return;
  if (session.authSyncTimer) clearTimeout(session.authSyncTimer);
  session.authSyncTimer = setTimeout(() => {
    session.authSyncTimer = null;
    emitAuthSnapshotNow(io, sessionId, session);
  }, Math.max(0, Number(debounceMs) || 800));
}

module.exports = {
  getDeviceRoomSize,
  emitToDevice,
  joinExclusiveDeviceRoom,
  verifyDeviceOwner,
  emitAuthSnapshotNow,
  scheduleAuthSnapshotSync
};
