const crypto = require("node:crypto");
const letters = require("./letters");

function verifyInitData(initData, botToken) {
  if (!initData || typeof initData !== "string" || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !Number.isFinite(authDate)) return null;
  if (Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest();
  let supplied;
  try { supplied = Buffer.from(receivedHash, "hex"); } catch { return null; }
  if (supplied.length !== calculated.length || !crypto.timingSafeEqual(supplied, calculated)) return null;
  let user;
  try { user = JSON.parse(params.get("user") || "null"); } catch { return null; }
  if (!user || !Number.isSafeInteger(Number(user.id))) return null;
  return { id: String(user.id), firstName: String(user.first_name || "") };
}

async function telegramSend(chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: {"content-type":"application/json"},
    body: JSON.stringify({chat_id: chatId, text, disable_web_page_preview: true})
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || "Telegram send failed");
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  const { initData } = req.body || {};
  const user = verifyInitData(initData, process.env.TELEGRAM_BOT_TOKEN || "");
  if (!user) return res.status(401).json({error:"Telegram verification failed"});
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!base || !key || !process.env.TELEGRAM_BOT_TOKEN) return res.status(503).json({error:"Server is not configured"});
  const headers = {apikey:key, Authorization:`Bearer ${key}`, "content-type":"application/json"};
  const lookup = await fetch(`${base}/rest/v1/subscribers?chat_id=eq.${encodeURIComponent(user.id)}&select=id`, {headers});
  if (!lookup.ok) return res.status(502).json({error:"Subscriber lookup failed"});
  const existing = await lookup.json();
  if (existing.length) return res.status(200).json({ok:true, alreadySubscribed:true});
  const first = letters[0];
  const firstLetter = `💌 ${first.title}\\n\\n${first.message}\\n\\n${first.note}`;
  try {
    await telegramSend(user.id, firstLetter);
  } catch (error) {
    return res.status(409).json({error:"Открой сначала чат с ботом и нажми Start, затем снова открой игру."});
  }
  const insert = await fetch(`${base}/rest/v1/subscribers`, {
    method:"POST", headers:{...headers, Prefer:"return=minimal"},
    body:JSON.stringify({chat_id:user.id})
  });
  if (!insert.ok) return res.status(502).json({error:"Could not save subscription"});
  return res.status(200).json({ok:true, subscribed:true});
};
