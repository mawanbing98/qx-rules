
/*
 * Quantumult X 全能流媒体与 AI 检测脚本
 * Version: 2.2
 *
 * AI:
 * Gemini / ChatGPT / Claude
 *
 * Streaming:
 * Netflix / Disney+ / YouTube Premium / TikTok / DAZN
 *
 * 新增：
 * IP出口地区与服务地区对比
 * TikTok验证码/403/429诊断
 * DAZN接口403独立诊断
 * Disney+地区跳转识别
 * 统一超时及错误处理
 *
 * 注意：
 * 网页可访问不代表账号、订阅、付款或播放已解锁。
 */

const POLICY = String($environment.params || "当前策略");

const CONFIG = {
  timeout: 8000,
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
};

// ======================================
// 1. 基础工具
// ======================================

function flag(code) {
  if (!code || !/^[A-Z]{2}$/i.test(String(code))) {
    return "";
  }

  return String.fromCodePoint.apply(
    null,
    String(code).toUpperCase().split("").map(function(c) {
      return 127397 + c.charCodeAt(0);
    })
  );
}

function country(code) {
  if (!code || !/^[A-Z]{2}$/i.test(String(code))) {
    return "未知";
  }

  code = String(code).toUpperCase();
  return flag(code) + " " + code;
}

function escapeHTML(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getHeader(headers, name) {
  if (!headers) return "";

  const target = name.toLowerCase();
  const keys = Object.keys(headers);

  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return String(headers[keys[i]]);
    }
  }

  return "";
}

function isSuccess(status) {
  return status >= 200 && status < 400;
}

function getJSON(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function line(name, message) {
  return name + ": " + message;
}

// ======================================
// 2. 地区提取
// ======================================

function getCountryFromText(text) {
  if (!text) return "";

  const patterns = [
    /"countryCode"\s*:\s*"([A-Z]{2})"/i,
    /"country_code"\s*:\s*"([A-Z]{2})"/i,
    /"Country"\s*:\s*"([A-Z]{2})"/,
    /"country"\s*:\s*"([A-Z]{2})"/i,
    /"region"\s*:\s*"([A-Z]{2})"/i,
    /(?:^|\n)loc=([A-Z]{2})(?:\n|$)/
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = String(text).match(patterns[i]);

    if (match) {
      return match[1].toUpperCase();
    }
  }

  return "";
}

function getDisneyRegion(text) {
  if (!text) return "";

  const patterns = [
    /disneyplus\.com\/[a-z]{2}-([a-z]{2})(?:[/?#]|$)/i,
    /\/[a-z]{2}-([a-z]{2})(?:[/?#]|$)/i
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = String(text).match(patterns[i]);

    if (match) {
      return match[1].toUpperCase();
    }
  }

  return "";
}

// ======================================
// 3. 统一请求
// ======================================

function request(options) {
  return new Promise(function(resolve) {
    let finished = false;

    const timer = setTimeout(function() {
      if (finished) return;

      finished = true;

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

      opts: {
        policy: POLICY,
        redirection: options.redirection !== false
      },

      headers: Object.assign({
        "User-Agent": CONFIG.userAgent,
        "Accept-Language": "en-US,en;q=0.9",
        "Accept": "text/html,application/json,*/*"
      }, options.headers || {}),

      body: options.body || ""
    };

    $task.fetch(req).then(function(resp) {
      if (finished) return;

      finished = true;
      clearTimeout(timer);

      resolve({
        status: Number(resp.statusCode) || 0,
        body: resp.body || "",
        headers: resp.headers || {},
        error: ""
      });

    }, function(err) {
      if (finished) return;

      finished = true;
      clearTimeout(timer);

      resolve({
        status: 0,
        body: "",
        headers: {},
        error: "network"
      });
    });
  });
}

// ======================================
// 4. IP出口地区
// ======================================

let ipRegionPromise = null;

function getIPRegion() {
  if (!ipRegionPromise) {
    ipRegionPromise = request({
      url: "https://www.cloudflare.com/cdn-cgi/trace"
    }).then(function(res) {
      if (res.status !== 200) return "";

      const match = res.body.match(
        /(?:^|\n)loc=([A-Z]{2})(?:\n|$)/
      );

      return match ? match[1] : "";
    }).catch(function() {
      return "";
    });
  }

  return ipRegionPromise;
}

function compareRegion(ip, service) {
  if (!ip || !service) {
    return "地区无法比较";
  }

  if (ip === service) {
    return "地区一致";
  }

  return "地区不一致 ⚠️";
}

// ======================================
// 5. Gemini
// ======================================

async function checkGemini() {
  const name = "Gemini";

  try {
    const res = await request({
      url: "https://gemini.google.com/",
      redirection: false
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const location = getHeader(res.headers, "Location");
    const body = res.body.toLowerCase();

    if (
      res.status === 403 ||
      res.status === 451 ||
      /unsupported|blocked|unavailable/.test(location.toLowerCase()) ||
      body.indexOf("not available in your country") !== -1
    ) {
      return line(name, "访问被拒绝或疑似地区限制 🚫");
    }

    if (isSuccess(res.status)) {
      const service = getCountryFromText(res.body);

      return line(
        name,
        "网页可访问 | IP:" + country(ip) +
        " | 页面:" + country(service) +
        " | " + compareRegion(ip, service) +
        " | 功能未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + res.status + " ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 6. ChatGPT
// ======================================

async function checkChatGPT() {
  const name = "ChatGPT";

  try {
    const res = await request({
      url: "https://chatgpt.com/"
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    if (res.status === 403 || res.status === 451) {
      return line(
        name,
        "网页访问被拒绝 | IP:" + country(ip) + " 🚫"
      );
    }

    if (isSuccess(res.status)) {
      return line(
        name,
        "网页可访问 | IP:" + country(ip) +
        " | 登录及使用资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + res.status + " ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 7. Claude
// ======================================

async function checkClaude() {
  const name = "Claude";

  try {
    const res = await request({
      url: "https://claude.ai/"
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    if (res.status === 403 || res.status === 451) {
      return line(
        name,
        "网页访问被拒绝 | IP:" + country(ip) + " 🚫"
      );
    }

    if (isSuccess(res.status)) {
      return line(
        name,
        "网页可访问 | IP:" + country(ip) +
        " | 登录及使用资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + res.status + " ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 8. Netflix
// ======================================

async function checkNetflix() {
  const name = "Netflix";

  try {
    const ids = ["80018499", "80197526"];

    const responses = await Promise.all(
      ids.map(function(id) {
        return request({
          url: "https://www.netflix.com/title/" + id
        });
      })
    );

    const ip = await getIPRegion();

    if (responses.every(function(r) {
      return !r.status;
    })) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const success = responses.filter(function(r) {
      return r.status === 200 && r.body.length > 500;
    });

    if (success.length > 0) {
      let service = "";

      for (let i = 0; i < success.length; i++) {
        service = getCountryFromText(success[i].body);
        if (service) break;
      }

      return line(
        name,
        "探测页面响应 " + success.length + "/2" +
        " | IP:" + country(ip) +
        " | 页面:" + country(service) +
        " | 完整片库未验证 ⚠️"
      );
    }

    if (responses.some(function(r) {
      return r.status === 403 || r.status === 451;
    })) {
      return line(name, "探测请求被拒绝，地区原因未确认 🚫");
    }

    return line(name, "目标页面未获得有效响应 ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 9. Disney+
// ======================================

async function checkDisney() {
  const name = "Disney+";

  try {
    const res = await request({
      url: "https://www.disneyplus.com/",
      redirection: false
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const location = getHeader(res.headers, "Location");
    const combined = location + "\n" + res.body;
    const lower = combined.toLowerCase();

    if (
      res.status === 403 ||
      res.status === 451 ||
      lower.indexOf("unavailable in your region") !== -1
    ) {
      return line(name, "网页访问被拒绝或地区不可用 🚫");
    }

    const service = getDisneyRegion(combined);

    if (isSuccess(res.status)) {
      return line(
        name,
        "网页响应正常 | IP:" + country(ip) +
        " | 页面地区:" + country(service) +
        " | " + compareRegion(ip, service) +
        " | 播放资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + res.status + " ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 10. YouTube Premium
// ======================================

async function checkYouTube() {
  const name = "YouTube";

  try {
    const res = await request({
      url: "https://www.youtube.com/premium",
      headers: {
        "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+111"
      }
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const body = res.body.toLowerCase();

    if (
      body.indexOf("premium is not available in your country") !== -1 ||
      body.indexOf("premium is not available in your region") !== -1
    ) {
      return line(name, "页面明确提示 Premium 地区不可用 🚫");
    }

    if (res.status === 403 || res.status === 451) {
      return line(name, "网页访问被拒绝 🚫");
    }

    if (res.status === 200 && res.body.length > 1000) {
      const service = getCountryFromText(res.body);

      return line(
        name,
        "Premium 页面可访问 | IP:" + country(ip) +
        " | 页面:" + country(service) +
        " | 订阅资格未验证 ⚠️"
      );
    }

    return line(name, "HTTP " + res.status + " ⚠️");

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 11. TikTok 专项检测
// ======================================

async function checkTikTok() {
  const name = "TikTok";

  try {
    const res = await request({
      url: "https://www.tiktok.com/"
    });

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    const body = res.body.toLowerCase();

    if (res.status === 429) {
      return line(
        name,
        "HTTP 429 请求过于频繁 | IP:" + country(ip) + " ⚠️"
      );
    }

    if (res.status === 403) {
      return line(
        name,
        "HTTP 403 访问被拒绝 | IP:" + country(ip) + " 🚫"
      );
    }

    if (res.status === 451) {
      return line(name, "HTTP 451 地区或法律限制 🚫");
    }

    if (
      body.indexOf("captcha") !== -1 ||
      body.indexOf("verify to continue") !== -1 ||
      body.indexOf("verify you are human") !== -1 ||
      body.indexOf("challenge-platform") !== -1
    ) {
      return line(
        name,
        "验证码或人机验证拦截 | IP:" + country(ip) + " ⚠️"
      );
    }

    if (
      body.indexOf("access denied") !== -1 ||
      body.indexOf("request blocked") !== -1
    ) {
      return line(name, "网页返回访问拦截提示 ⚠️");
    }

    if (res.status === 200 && res.body.length > 1000) {
      const service = getCountryFromText(res.body);

      return line(
        name,
        "网页可访问 | IP:" + country(ip) +
        " | 页面:" + country(service) +
        " | 视频及账号功能未验证 ⚠️"
      );
    }

    return line(
      name,
      "HTTP " + res.status + "，无法确认 ⚠️"
    );

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 12. DAZN 专项检测
// ======================================

function findProperty(obj, key) {
  if (!obj || typeof obj !== "object") return undefined;

  if (Object.prototype.hasOwnProperty.call(obj, key)) {
    return obj[key];
  }

  const keys = Object.keys(obj);

  for (let i = 0; i < keys.length; i++) {
    const value = obj[keys[i]];

    if (value && typeof value === "object") {
      const found = findProperty(value, key);
      if (found !== undefined) return found;
    }
  }

  return undefined;
}

function normalizeBoolean(value) {
  if (value === true || value === "true" || value === 1) {
    return true;
  }

  if (value === false || value === "false" || value === 0) {
    return false;
  }

  return null;
}

async function checkDAZN() {
  const name = "DAZN";

  try {
    const res = await request({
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

    const ip = await getIPRegion();

    if (!res.status) {
      return line(name, "连接失败或超时 ⚠️");
    }

    if (res.status === 403) {
      return line(
        name,
        "接口 HTTP 403 拒绝访问 | IP:" + country(ip) +
        " | 不能据此判定地区不支持 ⚠️"
      );
    }

    if (res.status === 429) {
      return line(name, "接口 HTTP 429 请求过于频繁 ⚠️");
    }

    if (res.status === 451) {
      return line(name, "接口 HTTP 451 地区或法律限制 🚫");
    }

    if (res.status !== 200) {
      return line(name, "接口 HTTP " + res.status + " ⚠️");
    }

    const data = getJSON(res.body);

    if (!data) {
      return line(name, "接口返回数据无法解析 ⚠️");
    }

    const allowed = normalizeBoolean(
      findProperty(data, "isAllowed")
    );

    const region =
      findProperty(data, "Country") ||
      findProperty(data, "country") ||
      findProperty(data, "countryCode") ||
      "";

    const service = /^[A-Z]{2}$/i.test(String(region))
      ? String(region).toUpperCase()
      : "";

    if (allowed === true) {
      return line(
        name,
        "接口 isAllowed=true | IP:" + country(ip) +
        " | 服务:" + country(service) +
        " | 实际播放未验证 ⚠️"
      );
    }

    if (allowed === false) {
      return line(
        name,
        "接口 isAllowed=false | IP:" + country(ip) +
        " | 服务:" + country(service) + " 🚫"
      );
    }

    return line(
      name,
      "接口正常，但授权字段无法确认 | IP:" +
      country(ip) + " ⚠️"
    );

  } catch (e) {
    return line(name, "检测异常 ⚠️");
  }
}

// ======================================
// 13. 执行检测
// ======================================

(async function main() {
  const start = Date.now();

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
    checks.map(async function(fn) {
      try {
        return await fn();
      } catch (e) {
        return "检测异常 ⚠️";
      }
    })
  );

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  const ip = await getIPRegion();

  const htmlResults = results.map(function(item) {
    return '<div class="item">' +
      escapeHTML(item) +
      '</div>';
  }).join("");

  const html = `
  <html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body {
        margin: 0;
        padding: 14px;
        background: #f2f3f7;
        color: #222;
        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      }

      .card {
        background: white;
        border-radius: 15px;
        padding: 16px;
        box-shadow: 0 2px 12px rgba(0,0,0,.06);
      }

      .title {
        text-align: center;
        font-size: 17px;
        font-weight: bold;
        margin-bottom: 12px;
      }

      .section {
        font-size: 12px;
        color: #777;
        padding: 8px 0;
        border-bottom: 1px solid #eee;
      }

      .item {
        font-size: 13px;
        line-height: 1.65;
        padding: 8px 0;
        border-bottom: 1px solid #eee;
        word-break: break-word;
      }

      .footer {
        text-align: center;
        font-size: 11px;
        color: #888;
        line-height: 1.9;
        padding-top: 12px;
      }
    </style>
  </head>

  <body>
    <div class="card">

      <div class="title">
        📺 流媒体与 AI 解锁检测
      </div>

      <div class="section">
        🌐 节点 IP 出口地区：${escapeHTML(country(ip))}
      </div>

      ${htmlResults}

      <div class="footer">
        Quantumult X · Version 2.2<br>
        检测耗时：${elapsed}s<br>
        节点/策略：${escapeHTML(POLICY)}<br>
        网页访问不等于账号、订阅或播放已解锁
      </div>

    </div>
  </body>
  </html>
  `;

  $done({
    title: "📺 流媒体与 AI 检测 v2.2",
    htmlMessage: html
  });

})().catch(function(error) {
  $done({
    title: "检测失败",
    htmlMessage: "<p>脚本执行失败，请检查 Quantumult X 日志。</p>"
  });
});
