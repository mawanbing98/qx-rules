/*
 * Quantumult X 流媒体与 AI 访问检测
 * Version: 2.1
 *
 * 服务：Gemini / ChatGPT / Claude / Netflix / Disney+ /
 *       YouTube Premium / TikTok / DAZN
 *
 * 说明：检测当前节点下的网页/API访问表现，
 *       不代替真实账号登录、订阅、付款或视频播放测试。
 *       证据不足时显示“未确认”，不虚报解锁。
 */

const POLICY = String($environment.params || "当前策略");

const CONFIG = {
  timeout: 8500,
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  netflixTestTitles: ["80018499", "80197526"]
};

// ------------------------------
// 通用工具
// ------------------------------

function escapeHTML(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function flagEmoji(code) {
  if (!code || !/^[A-Z]{2}$/i.test(String(code))) return "";
  return String.fromCodePoint.apply(
    null,
    String(code).toUpperCase().split("").map(function (c) {
      return 127397 + c.charCodeAt(0);
    })
  );
}

function countryText(code) {
  if (!code || !/^[A-Z]{2}$/i.test(String(code))) return "地区未知";
  const cc = String(code).toUpperCase();
  return flagEmoji(cc) + " " + cc;
}

function getHeader(headers, name) {
  if (!headers) return "";
  const target = String(name).toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) return String(headers[keys[i]]);
  }
  return "";
}

function getCountryFromText(text) {
  if (!text) return "";
  const patterns = [
    /"countryCode"\s*:\s*"([A-Z]{2})"/i,
    /"Country"\s*:\s*"([A-Z]{2})"/,
    /"country"\s*:\s*"([A-Z]{2})"/i,
    /"region"\s*:\s*"([A-Z]{2})"/i,
    /(?:^|\n)loc=([A-Z]{2})(?:\n|$)/
  ];
  for (let i = 0; i < patterns.length; i++) {
    const match = String(text).match(patterns[i]);
    if (match) return match[1].toUpperCase();
  }
  return "";
}

function isHttpSuccess(status) {
  return status >= 200 && status < 400;
}

function line(name, message) {
  return name + ": " + message;
}

// ------------------------------
// 统一请求模块
// ------------------------------

function request(options) {
  return new Promise(function (resolve) {
    let settled = false;

    let timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      resolve({
        status: 0,
        body: "",
        headers: {},
        error: "timeout"
      });
    }, CONFIG.timeout);

    const req = {
      url: options.url,
      method: options.method || "GET",
      headers: Object.assign({
        "User-Agent": CONFIG.userAgent,
        "Accept-Language": "en-US,en;q=0.9",
        "Accept": "text/html,application/json,*/*"
      }, options.headers || {}),
      body: options.body || "",
      opts: {
        policy: POLICY,
        redirection: options.redirection !== false,
        "auto-cookie": false
      }
    };

    $task.fetch(req).then(function (response) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      resolve({
        status: Number(response.statusCode) || 0,
        body: response.body || "",
        headers: response.headers || {},
        error: ""
      });
    }, function (reason) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      resolve({
        status: 0,
        body: "",
        headers: {},
        error: reason && reason.error ? String(reason.error) : "network"
      });
    });
  });
}

// ------------------------------
// Cloudflare 出口地区检测
// 只请求一次，供多个服务复用。
// ------------------------------

let exitRegionPromise = null;

function getExitRegion() {
  if (!exitRegionPromise) {
    exitRegionPromise = request({
      url: "https://www.cloudflare.com/cdn-cgi/trace"
    }).then(function (res) {
      if (res.status !== 200) return "";

      const match = res.body.match(
        /(?:^|\n)loc=([A-Z]{2})(?:\n|$)/
      );

      return match ? match[1].toUpperCase() : "";
    }).catch(function () {
      return "";
    });
  }

  return exitRegionPromise;
}

// ------------------------------
// Gemini
// ------------------------------

async function checkGemini() {
  const name = "Gemini";

  try {
    const response = await request({
      url: "https://gemini.google.com/",
      redirection: false
    });

    if (!response.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const location = getHeader(response.headers, "Location");
    const body = response.body.toLowerCase();
    const locationLower = location.toLowerCase();

    if (
      response.status === 403 ||
      response.status === 451 ||
      /unsupported|blocked|unavailable/.test(locationLower) ||
      body.indexOf("not available in your country") !== -1
    ) {
      return line(name, "访问被拒绝或疑似地区限制 🚫");
    }

    if (isHttpSuccess(response.status)) {
      let region = getCountryFromText(response.body);

      if (!region) {
        region = await getExitRegion();
      }

      return line(
        name,
        "网页可访问 ➔ 〖" +
        countryText(region) +
        "〗；账号及功能资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + response.status + "，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// ChatGPT / Claude
// ------------------------------

async function checkWebAI(name, url) {
  try {
    const results = await Promise.all([
      request({
        url: url,
        redirection: true
      }),
      getExitRegion()
    ]);

    const page = results[0];
    const region = results[1];

    if (!page.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    if (page.status === 403 || page.status === 451) {
      return line(
        name,
        "网页访问被拒绝 ➔ 〖" +
        countryText(region) +
        "〗；原因未确认 🚫"
      );
    }

    if (isHttpSuccess(page.status)) {
      return line(
        name,
        "网页可访问 ➔ 〖" +
        countryText(region) +
        "〗；登录及使用资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + page.status + "，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

function checkChatGPT() {
  return checkWebAI("ChatGPT", "https://chatgpt.com/");
}

function checkClaude() {
  return checkWebAI("Claude", "https://claude.ai/");
}

// ------------------------------
// Netflix
// ------------------------------

async function checkNetflix() {
  const name = "Netflix";

  try {
    const responses = await Promise.all(
      CONFIG.netflixTestTitles.map(function (id) {
        return request({
          url: "https://www.netflix.com/title/" +
            encodeURIComponent(id)
        });
      })
    );

    if (responses.every(function (r) {
      return !r.status;
    })) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const allText = responses.map(function (r) {
      return r.body || "";
    }).join(" ").toLowerCase();

    if (
      allText.indexOf("not available in your current region") !== -1 ||
      allText.indexOf("not available to watch in your area") !== -1
    ) {
      return line(
        name,
        "探测片页返回地区不可用提示；不代表整个服务不可用 ⚠️"
      );
    }

    const successCount = responses.filter(function (r) {
      return r.status === 200 &&
        (r.body || "").length > 500;
    }).length;

    if (successCount > 0) {
      let region = "";

      for (
        let i = 0;
        i < responses.length && !region;
        i++
      ) {
        region = getCountryFromText(responses[i].body);
      }

      if (!region) {
        region = await getExitRegion();
      }

      return line(
        name,
        "探测片页有正常响应（" +
        successCount + "/" + responses.length +
        "）➔ 〖" +
        countryText(region) +
        "〗；播放及完整片库未验证 ⚠️"
      );
    }

    if (responses.some(function (r) {
      return r.status === 403 || r.status === 451;
    })) {
      return line(name, "探测请求被拒绝；地区原因未确认 🚫");
    }

    return line(name, "探测片页未获有效响应，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// Disney+
// ------------------------------

async function checkDisney() {
  const name = "Disney+";

  try {
    const response = await request({
      url: "https://www.disneyplus.com/",
      redirection: false
    });

    if (!response.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const location = getHeader(response.headers, "Location");
    const combined = location + "\n" + response.body;
    const lower = combined.toLowerCase();

    if (
      response.status === 403 ||
      response.status === 451 ||
      lower.indexOf("unavailable in your region") !== -1 ||
      /\/unavailable(?:\/|$)/i.test(location)
    ) {
      return line(name, "访问受限或返回地区不可用提示 🚫");
    }

    let region = "";

    const localeMatch =
      combined.match(
        /disneyplus\.com\/([a-z]{2})-([a-z]{2})(?:[/?#]|$)/i
      ) ||
      combined.match(
        /(?:^|[\s"'])\/([a-z]{2})-([a-z]{2})(?:[/?#"'\s]|$)/i
      );

    if (localeMatch) {
      region = localeMatch[2].toUpperCase();
    }

    if (!region) {
      region = getCountryFromText(response.body);
    }

    if (isHttpSuccess(response.status)) {
      return line(
        name,
        region
          ? "网页响应正常 ➔ 〖" +
            countryText(region) +
            "〗；播放资格未验证 ⚠️"
          : "网页响应正常，但地区未知；播放资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + response.status + "，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// YouTube Premium
// ------------------------------

async function checkYouTube() {
  const name = "YouTube";

  try {
    const results = await Promise.all([
      request({
        url: "https://www.youtube.com/premium",
        headers: {
          "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+111"
        }
      }),
      getExitRegion()
    ]);

    const response = results[0];

    let region = getCountryFromText(response.body);

    if (!region) {
      region = results[1];
    }

    if (!response.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const body = response.body.toLowerCase();

    if (
      body.indexOf("premium is not available in your country") !== -1 ||
      body.indexOf("premium is not available in your region") !== -1
    ) {
      return line(name, "页面明确提示 Premium 在该地区不可用 🚫");
    }

    if (response.status === 403 || response.status === 451) {
      return line(
        name,
        "网页访问被拒绝 ➔ 〖" +
        countryText(region) +
        "〗🚫"
      );
    }

    if (
      response.status === 200 &&
      response.body.length > 1000
    ) {
      return line(
        name,
        "Premium 页面可访问 ➔ 〖" +
        countryText(region) +
        "〗；订阅/付款资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + response.status + "，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// TikTok
// ------------------------------

async function checkTikTok() {
  const name = "TikTok";

  try {
    const results = await Promise.all([
      request({
        url: "https://www.tiktok.com/"
      }),
      getExitRegion()
    ]);

    const response = results[0];

    const region =
      getCountryFromText(response.body) ||
      results[1];

    if (!response.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const body = response.body.toLowerCase();

    if (
      body.indexOf("captcha") !== -1 ||
      body.indexOf("verify to continue") !== -1 ||
      body.indexOf("access denied") !== -1
    ) {
      return line(
        name,
        "检测到验证码或访问限制 ➔ 〖" +
        countryText(region) +
        "〗⚠️"
      );
    }

    if (response.status === 403 || response.status === 451) {
      return line(
        name,
        "网页访问被拒绝 ➔ 〖" +
        countryText(region) +
        "〗🚫"
      );
    }

    if (
      response.status === 200 &&
      response.body.length > 1000
    ) {
      return line(
        name,
        "网页有正常响应 ➔ 〖" +
        countryText(region) +
        "〗；视频/账号功能未验证 ⚠️"
      );
    }

    return line(name, "未获得有效网页响应，无法确认 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// DAZN
// ------------------------------

function findPropertyRecursive(object, wantedKey) {
  if (!object || typeof object !== "object") {
    return undefined;
  }

  if (
    Object.prototype.hasOwnProperty.call(object, wantedKey)
  ) {
    return object[wantedKey];
  }

  const keys = Object.keys(object);

  for (let i = 0; i < keys.length; i++) {
    const value = object[keys[i]];

    if (value && typeof value === "object") {
      const found = findPropertyRecursive(
        value,
        wantedKey
      );

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function findPropertyCaseInsensitive(object, wantedKey) {
  if (!object || typeof object !== "object") {
    return undefined;
  }

  const keys = Object.keys(object);

  for (let i = 0; i < keys.length; i++) {
    if (
      keys[i].toLowerCase() === wantedKey.toLowerCase()
    ) {
      return object[keys[i]];
    }
  }

  for (let j = 0; j < keys.length; j++) {
    const value = object[keys[j]];

    if (value && typeof value === "object") {
      const found = findPropertyCaseInsensitive(
        value,
        wantedKey
      );

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function normalizeBoolean(value) {
  if (
    value === true ||
    value === "true" ||
    value === 1
  ) return true;

  if (
    value === false ||
    value === "false" ||
    value === 0
  ) return false;

  return null;
}

async function checkDAZN() {
  const name = "DAZN";

  try {
    const response = await request({
      url: "https://startup.core.indazn.com/misl/v5/Startup",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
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

    if (!response.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    if (response.status !== 200) {
      return line(
        name,
        "接口返回 HTTP " + response.status + " ⚠️"
      );
    }

    let data;

    try {
      data = JSON.parse(response.body);
    } catch (e) {
      return line(name, "接口响应不是有效 JSON，无法确认 ⚠️");
    }

    const allowedValue = findPropertyRecursive(
      data,
      "isAllowed"
    );

    const allowed = normalizeBoolean(allowedValue);

    const regionValue =
      findPropertyCaseInsensitive(data, "Country") ||
      findPropertyCaseInsensitive(data, "countryCode");

    const region =
      regionValue && /^[A-Z]{2}$/i.test(String(regionValue))
        ? String(regionValue).toUpperCase()
        : "";

    if (allowed === true) {
      return line(
        name,
        "Startup 接口返回 isAllowed=true ➔ 〖" +
        countryText(region) +
        "〗；实际播放未验证 ⚠️"
      );
    }

    if (allowed === false) {
      return line(
        name,
        "Startup 接口返回 isAllowed=false ➔ 〖" +
        countryText(region) +
        "〗🚫"
      );
    }

    return line(
      name,
      "接口响应正常，但缺少可识别的 isAllowed 布尔值 ➔ 〖" +
      countryText(region) +
      "〗⚠️"
    );

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ------------------------------
// 执行与 HTML 输出
// ------------------------------

(async function main() {
  const startTime = Date.now();

  const checks = [
    checkGemini,
    checkChatGPT,
    checkClaude,
    checkNetflix,
    checkDisney,
    checkYouTube,
    checkTikTok,
    checkDAZN
  ];

  const results = await Promise.all(
    checks.map(async function (check) {
      try {
        return await check();
      } catch (e) {
        return "检测异常 ⚠️";
      }
    })
  );

  const elapsed = (
    (Date.now() - startTime) / 1000
  ).toFixed(2);

  const resultHTML = results.map(function (item) {
    return '<div class="item">' +
      escapeHTML(item) +
      "</div>";
  }).join("");

  const html = `
  <html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body {
        margin: 0;
        padding: 14px;
        background: #f3f4f6;
        color: #202124;
        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      }

      .card {
        background: #fff;
        border-radius: 14px;
        padding: 16px;
        box-shadow: 0 2px 10px rgba(0,0,0,.06);
      }

      .title {
        text-align: center;
        font-size: 17px;
        font-weight: 700;
        padding-bottom: 12px;
      }

      .item {
        font-size: 13px;
        line-height: 1.65;
        padding: 8px 0;
        border-bottom: 1px solid #eee;
        word-break: break-word;
      }

      .footer {
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid #eee;
        text-align: center;
        font-size: 11px;
        line-height: 1.8;
        color: #777;
        word-break: break-all;
      }
    </style>
  </head>

  <body>
    <div class="card">
      <div class="title">
        📺 流媒体与 AI 访问检测
      </div>

      ${resultHTML}

      <div class="footer">
        Quantumult X · v2.1 · 耗时 ${elapsed}s<br>
        节点/策略：${escapeHTML(POLICY)}<br>
        “网页可访问”不等于账号、订阅或播放已解锁
      </div>
    </div>
  </body>
  </html>`;

  $done({
    title: "📺 流媒体与 AI 检测",
    htmlMessage: html
  });

})().catch(function (error) {
  $done({
    title: "流媒体检测",
    htmlMessage: "<p>脚本执行失败，请检查 Quantumult X 日志。</p>"
  });
});
