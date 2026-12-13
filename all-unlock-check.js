/*
 * Quantumult X 全能流媒体与 AI 解锁检测脚本 (社区成熟接口整合版)
 * 支持：Gemini / ChatGPT / Claude / Netflix / Disney+ / YouTube / TikTok / Dazn
 */

const policy = $environment.params;
const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

// 国家代码转国旗 Emoji
function flagEmoji(code) {
  if (!code || code.length !== 2) return "";
  const upper = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return "";
  const base = 127397;
  return String.fromCodePoint(...upper.split("").map((c) => base + c.charCodeAt(0)));
}

// 统一请求封装（自带 6 秒超时保护，防止单个网站卡死整个弹窗）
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
          "User-Agent": options.mobile ? MOBILE_UA : DESKTOP_UA,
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

// 1. Gemini 检测
async function checkGemini() {
  const res = await request({ url: "https://gemini.google.com/app" });
  if (res.status === 0) return "Gemini: 连接超时 ⚠️";
  // Google 开放 Gemini 地区的特征标识位或正常 200/302 跳转
  if (res.body.includes("45631641") || (res.status === 200 && !res.body.includes("not available in your country") && !res.body.includes("unsupported"))) {
    const m = res.body.match(/,2,1,200,"([A-Z]{2})"/) || res.body.match(/"countryCode":"([A-Z]{2})"/);
    let region = m ? m[1] : "";
    if (!region) {
      const trace = await request({ url: "https://www.google.com/search?q=ip" });
      const tm = trace.body.match(/"countryCode":"([A-Z]{2})"/);
      if (tm) region = tm[1];
    }
    return `Gemini: 支持 ➔ 〖${flagEmoji(region)} ${region || "可用"}〗🎉`;
  }
  return "Gemini: 未支持 🚫";
}

// 2. ChatGPT 检测 (官方 trace 接口)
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

// 3. Claude 检测 (官方 trace 接口)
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

// 4. Netflix 检测 (非自制剧 + 自制剧双检)
async function checkNetflix() {
  const full = await request({ url: "https://www.netflix.com/title/80018499" });
  if (full.status === 0) return "Netflix: 连接超时 ⚠️";
  if (full.status === 200) {
    const m = full.body.match(/"countryCode":"([A-Z]{2})"/);
    const region = m ? m[1] : "";
    return `Netflix: 完整支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  const orig = await request({ url: "https://www.netflix.com/title/80197526" });
  if (orig.status === 200) {
    return "Netflix: 仅自制剧 ⚠️";
  }
  return "Netflix: 未支持 🚫";
}

// 5. Disney+ 检测 (官方 bamgrid API + 主页回退)
async function checkDisney() {
  const api = await request({
    url: "https://disney.api.edge.bamgrid.com/devices",
    method: "POST",
    headers: {
      "Authorization": "Bearer ZGlzbmV5JmJyb3dzZXImMS4wLjA.Cu56AgSfBTD0egPfRA2SWyBvBEBxdG1681868432350",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      applicationRuntime: "chrome",
      attributes: { browserName: "chrome", browserVersion: "124.0.0.0", operatingSystem: "macintosh" },
      deviceFamily: "browser",
      deviceLanguage: "en",
      deviceProfile: "macosx"
    })
  });

  const headerRegion = api.headers["x-bamtech-region"] || api.headers["X-Bamtech-Region"];
  if (headerRegion && /^[A-Z]{2}$/i.test(headerRegion)) {
    const r = headerRegion.toUpperCase();
    return `Disney+: 支持 ➔ 〖${flagEmoji(r)} ${r}〗🎉`;
  }

  // 回退方案：主页地域识别
  const home = await request({ url: "https://www.disneyplus.com/" });
  if (home.status === 0) return "Disney+: 连接超时 ⚠️";
  if (home.status === 200 && !home.body.includes("unavailable") && !home.body.includes("not-available")) {
    const m = home.body.match(/region=([A-Z]{2})/i) || home.body.match(/"countryCode":"([A-Z]{2})"/i);
    const region = m ? m[1].toUpperCase() : "";
    return `Disney+: 支持 ➔ 〖${flagEmoji(region)} ${region || "OK"}〗🎉`;
  }
  return "Disney+: 未支持 🚫";
}

// 6. YouTube Premium 检测 (携带 CONSENT Cookie 绕过地区拦截)
async function checkYouTube() {
  const res = await request({
    url: "https://www.youtube.com/premium",
    headers: {
      "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+111"
    }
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

// 8. Dazn 检测 (官方 startup API)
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

// 并发执行所有检测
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
