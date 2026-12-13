/*
 * Quantumult X 全能流媒体与 AI 解锁检测脚本 (精准修复版)
 * 支持：Gemini / ChatGPT / Claude / Netflix / Disney+ / YouTube / TikTok / Dazn
 */

const policy = $environment.params;
const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function flagEmoji(code) {
  if (!code || code.length !== 2) return "";
  const upper = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return "";
  const base = 127397;
  return String.fromCodePoint(...upper.split("").map((c) => base + c.charCodeAt(0)));
}

function request(options) {
  return new Promise((resolve) => {
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        resolve({ status: 0, body: "", headers: {} });
      }
    }, 6000);

    const req = {
      url: options.url,
      method: options.method || "GET",
      opts: { policy: policy, redirection: options.redirection !== false },
      headers: Object.assign(
        {
          "User-Agent": DESKTOP_UA,
          "Accept-Language": "en-US,en;q=0.9"
        },
        options.headers || {}
      ),
      body: options.body || ""
    };

    $task.fetch(req).then(
      (resp) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          resolve({
            status: resp.statusCode,
            body: resp.body || "",
            headers: resp.headers || {}
          });
        }
      },
      () => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          resolve({ status: 0, body: "", headers: {} });
        }
      }
    );
  });
}

// 1. Gemini 检测 (不跟随登录跳转，直接检测首页可用性与 Google 落地地区)
async function checkGemini() {
  const res = await request({ url: "https://gemini.google.com/", redirection: false });
  if (res.status === 0) return "Gemini: 连接超时 ⚠️";

  const loc = res.headers["Location"] || res.headers["location"] || "";
  // 如果被重定向到 unsupported 或 blocked 页面则不支持
  if (loc.includes("unsupported") || loc.includes("blocked") || res.body.includes("not available in your country")) {
    return "Gemini: 未支持 🚫";
  }

  // 正常访问首页(200)或跳转至登录页(302)均代表当前 IP 允许访问 Gemini
  if (res.status === 200 || res.status === 302) {
    let region = "";
    const m = res.body.match(/,2,1,200,"([A-Z]{2})"/) || res.body.match(/"countryCode":"([A-Z]{2})"/);
    if (m) {
      region = m[1];
    } else {
      // 通过 Google 首页或 trace 补充获取 Google 认定的落地国家
      const gRes = await request({ url: "https://www.google.com/", redirection: false });
      const gLoc = gRes.headers["Location"] || gRes.headers["location"] || "";
      const gm = gLoc.match(/google\.([a-z]{2,3})/i) || gRes.body.match(/"countryCode":"([A-Z]{2})"/);
      if (gm) {
        const code = gm[1].toUpperCase();
        region = code === "COM" ? "US" : (code.length === 2 ? code : "");
      }
    }
    return `Gemini: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return "Gemini: 未支持 🚫";
}

// 2. ChatGPT 检测
async function checkChatGPT() {
  const res = await request({ url: "https://chatgpt.com/cdn-cgi/trace" });
  if (res.status === 0) return "ChatGPT: 连接超时 ⚠️";
  const m = res.body.match(/loc=([A-Z]{2})/);
  if (m) {
    const region = m[1];
    const blocked = ["CN", "HK", "MO", "RU", "KP", "IR", "BY", "CU", "SY"].includes(region);
    return blocked
      ? `ChatGPT: 未支持 ➔ 〖${flagEmoji(region)} ${region}〗🚫`
      : `ChatGPT: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }
  return "ChatGPT: 未支持 🚫";
}

// 3. Claude 检测
async function checkClaude() {
  const res = await request({ url: "https://claude.ai/cdn-cgi/trace" });
  if (res.status === 0) return "Claude: 连接超时 ⚠️";
  const m = res.body.match(/loc=([A-Z]{2})/);
  if (m) {
    const region = m[1];
    const blocked = ["CN", "HK", "MO", "RU", "KP", "IR", "BY", "CU", "SY"].includes(region);
    return blocked
      ? `Claude: 未支持 ➔ 〖${flagEmoji(region)} ${region}〗🚫`
      : `Claude: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }
  return "Claude: 未支持 🚫";
}

// 4. Netflix 检测
async function checkNetflix() {
  const full = await request({ url: "https://www.netflix.com/title/80018499" });
  if (full.status === 0) return "Netflix: 连接超时 ⚠️";
  if (full.status === 200) {
    const m = full.body.match(/"countryCode":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `Netflix: 完整支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  const orig = await request({ url: "https://www.netflix.com/title/80197526" });
  if (orig.status === 200) return "Netflix: 仅自制剧 ⚠️";
  return "Netflix: 未支持 🚫";
}

// 5. Disney+ 检测 (参考 KOP-XIAO 原版重定向 Location 提取地区码)
async function checkDisney() {
  const res = await request({ url: "https://www.disneyplus.com/", redirection: false });
  if (res.status === 0) return "Disney+: 连接超时 ⚠️";

  const loc = res.headers["Location"] || res.headers["location"] || "";
  if (loc.includes("unavailable") || res.status === 403) {
    return "Disney+: 未支持 🚫";
  }

  // 匹配跳转路径中的国家码，例如 https://www.disneyplus.com/en-jp 或 /ja-jp
  const locMatch = loc.match(/disneyplus\.com\/[a-z]{2}-([a-z]{2})/i);
  if (locMatch) {
    const region = locMatch[1].toUpperCase();
    return `Disney+: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }

  if (res.status === 200 || res.status === 301 || res.status === 302) {
    const bodyMatch = res.body.match(/region=([A-Z]{2})/i) || res.body.match(/"countryCode":"([A-Z]{2})"/i);
    const region = bodyMatch ? bodyMatch[1].toUpperCase() : "US";
    return `Disney+: 支持 ➔ 〖${flagEmoji(region)} ${region}〗🎉`;
  }
  return "Disney+: 未支持 🚫";
}

// 6. YouTube Premium 检测
async function checkYouTube() {
  const res = await request({
    url: "https://www.youtube.com/premium",
    headers: { "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+111" }
  });
  if (res.status === 0) return "YouTube: 连接超时 ⚠️";
  if (res.status === 200 && !res.body.includes("Premium is not available in your country")) {
    const m = res.body.match(/"countryCode":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `YouTube: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return "YouTube: 未支持 🚫";
}

// 7. TikTok 检测
async function checkTikTok() {
  const res = await request({ url: "https://www.tiktok.com/" });
  if (res.status === 0) return "TikTok: 连接超时 ⚠️";
  if (res.status === 200 && res.body.length > 5000) {
    const m = res.body.match(/"region":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `TikTok: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return "TikTok: 未支持 🚫";
}

// 8. Dazn 检测
async function checkDazn() {
  const res = await request({
    url: "https://startup.core.indazn.com/misl/v5/Startup",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      LandingPageKey: "generic",
      Languages: "en-US,en",
      Platform: "web",
      PlatformAttributes: {},
      Manufacturer: "",
      PromoCode: "",
      Version: "2"
    })
  });
  if (res.status === 0) return "Dazn: 连接超时 ⚠️";
  if (res.status === 200 && res.body.includes("Region")) {
    const m = res.body.match(/"Country":"([A-Z]{2})"/i);
    const region = m ? m[1].toUpperCase() : "";
    if (res.body.includes('"isAllowed":true') || region) {
      return `Dazn: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
    }
  }
  return "Dazn: 未支持 🚫";
}

(async () => {
  const results = await Promise.all([
    checkGemini(),
    checkChatGPT(),
    checkClaude(),
    checkNetflix(),
    checkDisney(),
    checkYouTube(),
    checkTikTok(),
    checkDazn()
  ]);

  const html = `
    <p style="text-align:center;font-family:-apple-system;font-size:15px;line-height:1.85;">
      <b>--------------------------</b><br>
      ${results.join("<br>")}
      <br><b>--------------------------</b><br>
      <span style="color:#d9534f;font-weight:bold;">节点 ➔ ${policy}</span>
    </p>
  `;

  $done({
    title: "📺 流媒体与 AI 解锁查询",
    htmlMessage: html
  });
})();
