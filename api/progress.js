const crypto = require("node:crypto");

function verifyInitData(initData, botToken) {
  if (!initData || typeof initData !== "string" || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !Number.isFinite(authDate)) return null;
  if (Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  params.delete("hash");
  const dataCheckString = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => `${key}=${value}`).join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest();
  let supplied;
  try { supplied = Buffer.from(receivedHash, "hex"); } catch { return null; }
  if (supplied.length !== calculated.length || !crypto.timingSafeEqual(supplied, calculated)) return null;
  let user;
  try { user = JSON.parse(params.get("user") || "null"); } catch { return null; }
  if (!user || !Number.isSafeInteger(Number(user.id))) return null;
  return { id: String(user.id) };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const user = verifyInitData((req.body || {}).initData, process.env.TELEGRAM_BOT_TOKEN || "");
  if (!user) return res.status(401).json({ error: "Telegram verification failed" });
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!base || !key) return res.status(503).json({ error: "Server is not configured" });
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const response = await fetch(`${base}/rest/v1/subscribers?chat_id=eq.${encodeURIComponent(user.id)}&select=daily_opt_in,last_opened_index,last_opened_at`, { headers });
  if (!response.ok) return res.status(502).json({ error: "Could not read progress" });
  const rows = await response.json();
  const subscriber = rows[0];
  const subscribed = !!(subscriber && subscriber.daily_opt_in);
  const lastOpened = subscribed ? Number(subscriber.last_opened_index ?? 0) : -1;
  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  const releaseToday = new Date(now);
  releaseToday.setUTCHours(9, 0, 0, 0);
  const lastOpenedDate = subscriber && subscriber.last_opened_at
    ? new Date(subscriber.last_opened_at).toISOString().slice(0, 10)
    : "";
  const canOpenToday = !subscribed || (now >= releaseToday && lastOpenedDate !== todayUtc);
  return res.status(200).json({ ok: true, subscribed, lastOpenedIndex: lastOpened, canOpenToday });
};
