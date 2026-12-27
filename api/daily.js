const WEB_APP_URL = "https://pochta-neobyknovennykh-pisem.vercel.app/";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  const auth = req.headers.authorization || "";
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).send("Unauthorized");
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!base || !key || !token) return res.status(503).send("Server is not configured");

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const response = await fetch(`${base}/rest/v1/subscribers?select=chat_id,last_opened_index,last_opened_at&daily_opt_in=eq.true`, { headers });
  if (!response.ok) return res.status(502).send("Could not read subscribers");

  const subscribers = await response.json();
  let sent = 0, skipped = 0, failed = 0;
  const todayUtc = new Date().toISOString().slice(0, 10);
  for (const subscriber of subscribers) {
    const lastOpenedDate = subscriber.last_opened_at ? new Date(subscriber.last_opened_at).toISOString().slice(0, 10) : "";
    if (lastOpenedDate >= todayUtc) { skipped++; continue; }
    const nextIndex = Number.isInteger(subscriber.last_opened_index) ? subscriber.last_opened_index + 1 : 1;
    if (!subscriber.chat_id || nextIndex >= 20) { skipped++; continue; }

    const message = "💌 Для тебя пришло новое письмо!\n\nЗагляни на почту и открой следующее письмо.\n\nНажми на кнопку «Открыть игру».\n\nТвой конверт уже ждёт тебя… ✨";
    try {
      const result = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: subscriber.chat_id,
          text: message,
          reply_markup: {
            inline_keyboard: [[
              { text: "Открыть игру", web_app: { url: WEB_APP_URL } }
            ]]
          },
          disable_web_page_preview: true
        })
      });
      const data = await result.json();
      if (!result.ok || !data.ok) throw new Error(data.description || "Telegram error");
      sent++;
    } catch (error) { failed++; }
  }
  return res.status(200).json({ ok: true, total: subscribers.length, sent, skipped, failed });
};
