/*
 * Quantumult X 常用 AI 与流媒体全能解锁检测 (本地独立版)
 * 支持：Gemini / ChatGPT / Claude / Netflix / Disney+ / YouTube / TikTok
 */

const policy = $environment.params;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

function fetchUrl(url, headers = {}) {
  return new Promise((resolve) => {
    $task.fetch({
      url: url,
      opts: { policy: policy, redirection: true },
      headers: Object.assign({ "User-Agent": UA }, headers)
    }).then(
      (resp) => resolve({ status: resp.statusCode, body: resp.body || "", headers: resp.headers || {} }),
      () => resolve({ status: 0, body: "", headers: {} })
    );
  });
}

function flagEmoji(code) {
  if (!code || code.length !== 2) return "";
  const base = 127397;
  return String.fromCodePoint(...code.toUpperCase().split("").map((c) => base + c.charCodeAt(0)));
}

async function checkGemini() {
  const res = await fetchUrl("https://gemini.google.com");
  if (res.status === 200 && !res.body.includes("unsupported") && !res.body.includes("not available in your country")) {
    const m = res.body.match(/"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `Gemini: 支持 ➔ 〖${flagEmoji(region)} ${region || "可用"}〗🎉`;
  }
  return res.status === 0 ? "Gemini: 连接超时 ⚠️" : "Gemini: 未支持 🚫";
}

async function checkChatGPT() {
  const res = await fetchUrl("https://chatgpt.com/cdn-cgi/trace");
  if (res.status === 200 && res.body.includes("loc=")) {
    const m = res.body.match(/loc=([A-Z]{2})/);
    const region = m ? m[1] : "";
    const blocked = ["CN", "HK", "MO", "RU", "KP", "IR"].includes(region);
    return blocked
      ? `ChatGPT: 未支持 ➔ 〖${flagEmoji(region)} ${region}〗🚫`
      : `ChatGPT: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }
  return res.status === 0 ? "ChatGPT: 连接超时 ⚠️" : "ChatGPT: 未支持 🚫";
}

async function checkClaude() {
  const res = await fetchUrl("https://claude.ai/cdn-cgi/trace");
  if (res.status === 200 && res.body.includes("loc=")) {
    const m = res.body.match(/loc=([A-Z]{2})/);
    const region = m ? m[1] : "";
    const blocked = ["CN", "HK", "MO", "RU", "KP", "IR"].includes(region);
    return blocked
      ? `Claude: 未支持 ➔ 〖${flagEmoji(region)} ${region}〗🚫`
      : `Claude: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }
  return res.status === 0 ? "Claude: 连接超时 ⚠️" : "Claude: 未支持 🚫";
}

async function checkNetflix() {
  // 80018499 为非自制剧检测片源，能看代表完整解锁
  const full = await fetchUrl("https://www.netflix.com/title/80018499");
  if (full.status === 200) {
    const m = full.body.match(/"countryCode":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `Netflix: 完整支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  const orig = await fetchUrl("https://www.netflix.com/title/80197526");
  if (orig.status === 200) {
    return "Netflix: 仅自制剧 ⚠️";
  }
  return full.status === 0 ? "Netflix: 连接超时 ⚠️" : "Netflix: 未支持 🚫";
}

async function checkDisney() {
  const res = await fetchUrl("https://www.disneyplus.com");
  if (res.status === 200 && !res.body.includes("unavailable")) {
    const m = res.body.match(/"countryCode":"([A-Z]{2})"/i) || res.body.match(/region=([A-Z]{2})/i);
    const region = m ? m[1].toUpperCase() : "";
    return `Disney+: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return res.status === 0 ? "Disney+: 连接超时 ⚠️" : "Disney+: 未支持 🚫";
}

async function checkYouTube() {
  const res = await fetchUrl("https://www.youtube.com/premium");
  if (res.status === 200 && !res.body.includes("Premium is not available in your country")) {
    const m = res.body.match(/"countryCode":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `YouTube: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return res.status === 0 ? "YouTube: 连接超时 ⚠️" : "YouTube: 未支持 🚫";
}

async function checkTikTok() {
  const res = await fetchUrl("https://www.tiktok.com");
  if (res.status === 200 && res.body.length > 5000) {
    const m = res.body.match(/"region":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `TikTok: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return res.status === 0 ? "TikTok: 连接超时 ⚠️" : "TikTok: 未支持 🚫";
}

(async () => {
  const results = await Promise.all([
    checkGemini(),
    checkChatGPT(),
    checkClaude(),
    checkNetflix(),
    checkDisney(),
    checkYouTube(),
    checkTikTok()
  ]);

  const html = `
    <p style="text-align:center;font-family:-apple-system;font-size:15px;line-height:1.8;">
      <b>--------------------------</b><br>
      ${results.join("<br>")}
      <br><b>--------------------------</b><br>
      <span style="color:#d9534f;font-weight:bold;">节点 ➔ ${policy}</span>
    </p>
  `;

  $done({
    title: "📺 常用服务解锁查询",
    htmlMessage: html
  });
})();
