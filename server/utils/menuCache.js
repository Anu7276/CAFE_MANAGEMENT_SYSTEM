const { getSharedRedisClient } = require('../middleware/rateLimiter');

const MENU_CACHE_PREFIX = 'emerald:menu:';
const MENU_CACHE_TTL_SEC = 300; // 5 minutes

async function getCachedMenu(keySuffix) {
  const client = getSharedRedisClient();
  if (!client || client.status !== 'ready') return null;
  try {
    const raw = await client.get(`${MENU_CACHE_PREFIX}${keySuffix}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function setCachedMenu(keySuffix, payload) {
  const client = getSharedRedisClient();
  if (!client || client.status !== 'ready') return;
  try {
    await client.set(`${MENU_CACHE_PREFIX}${keySuffix}`, JSON.stringify(payload), 'EX', MENU_CACHE_TTL_SEC);
  } catch {}
}

async function invalidateMenuCache() {
  const client = getSharedRedisClient();
  if (!client || client.status !== 'ready') return;
  try {
    const keys = await client.keys(`${MENU_CACHE_PREFIX}*`);
    if (keys.length > 0) {
      await client.del(...keys);
    }
  } catch {}
}

module.exports = {
  getCachedMenu,
  setCachedMenu,
  invalidateMenuCache
};
