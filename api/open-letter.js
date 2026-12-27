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

const letters = require("./letters");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};
  const user = verifyInitData(body.initData, process.env.TELEGRAM_BOT_TOKEN || "");
  if (!user) return res.status(401).json({ error: "Telegram verification failed" });

  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0 || index >= letters.length) {
    return res.status(400).json({ error: "Invalid letter" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!token || !base || !key) return res.status(503).json({ error: "Server is not configured" });

  const headers = { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" };
  const lookup = await fetch(`${base}/rest/v1/subscribers?chat_id=eq.${encodeURIComponent(user.id)}&select=id,daily_opt_in,last_opened_index,last_opened_at`, { headers });
  if (!lookup.ok) return res.status(502).json({ error: "Subscriber lookup failed" });
  const rows = await lookup.json();
  const subscriber = rows[0] || null;
  const lastOpened = subscriber && Number.isInteger(subscriber.last_opened_index) ? subscriber.last_opened_index : -1;
  const expectedIndex = subscriber && subscriber.daily_opt_in ? lastOpened + 1 : 0;
  const now = new Date();
  const todayUtc = now.toISOString().slice(0, 10);
  const releaseToday = new Date(now);
  releaseToday.setUTCHours(9, 0, 0, 0);
  const lastOpenedDate = subscriber && subscriber.last_opened_at
    ? new Date(subscriber.last_opened_at).toISOString().slice(0, 10)
    : "";

  if (subscriber && subscriber.daily_opt_in && (now < releaseToday || lastOpenedDate === todayUtc)) {
    return res.status(429).json({ error: "Сегодняшнее письмо уже открыто. Следующий конверт появится завтра утром. 💌" });
  }

  if (index !== expectedIndex) {
    return res.status(409).json({ error: "Это письмо пока закрыто или уже было открыто. Открой следующий конверт по порядку." });
  }

  const letter = letters[index];
  const message = `💌 ${letter.title}\n\n${letter.message}\n\n${letter.note}`;
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: user.id, text: message, disable_web_page_preview: true })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) return res.status(502).json({ error: result.description || "Telegram send failed" });

  let saved;
  if (!subscriber) {
    saved = await fetch(`${base}/rest/v1/subscribers`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        chat_id: user.id,
        daily_opt_in: true,
        created_at: new Date().toISOString(),
        last_opened_index: index,
        last_opened_at: new Date().toISOString()
      })
    });
  } else {
    saved = await fetch(`${base}/rest/v1/subscribers?chat_id=eq.${encodeURIComponent(user.id)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        daily_opt_in: true,
        ...(index === 0 && !subscriber.daily_opt_in ? { created_at: new Date().toISOString() } : {}),
        last_opened_index: index,
        last_opened_at: new Date().toISOString()
      })
    });
  }
  if (!saved.ok) return res.status(502).json({ error: "Письмо отправлено, но не удалось сохранить прогресс. Напиши нам, если письмо не появится в игре." });

  return res.status(200).json({ ok: true, sent: true, nextIndex: index + 1 });
};
