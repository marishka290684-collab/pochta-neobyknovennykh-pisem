const letters = require("./letters");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  const auth = req.headers.authorization || "";
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).send("Unauthorized");
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!base || !key || !token) return res.status(503).send("Server is not configured");
  const headers = {apikey:key, Authorization:`Bearer ${key}`};
  const response = await fetch(`${base}/rest/v1/subscribers?select=chat_id,created_at&daily_opt_in=eq.true&order=created_at.asc`, {headers});
  if (!response.ok) return res.status(502).send("Could not read subscribers");
  const subscribers = await response.json();
  const now = Date.now();
  let sent = 0, skipped = 0, failed = 0;
  for (const subscriber of subscribers) {
    const created = new Date(subscriber.created_at).getTime();
    const day = Math.floor((now - created) / 86400000);
    if (!subscriber.chat_id || day < 1 || day > letters.length) { skipped++; continue; }
    const letter = letters[day - 1];
    const message = `💌 ${letter.title}\n\n${letter.message}\n\n${letter.note}`;
    try {
      const result = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method:"POST", headers:{"content-type":"application/json"},
        body:JSON.stringify({chat_id:subscriber.chat_id,text:message,disable_web_page_preview:true})
      });
      const data = await result.json();
      if (!result.ok || !data.ok) throw new Error(data.description || "Telegram error");
      sent++;
    } catch (error) { failed++; }
  }
  return res.status(200).json({ok:true,total:subscribers.length,sent,skipped,failed});
};
