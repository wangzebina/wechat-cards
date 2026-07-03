/**
 * 微信卡片工具 - 服务端
 * 完全自包含：抓取 + 生成卡片图片 + 托管卡片页面
 * 部署到 Render / Railway / 任何 Node.js 主机即可使用
 */

const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const QRCode = require('qrcode');
const path = require('path');
const crypto = require('crypto');
const { generateCardImage } = require('./card-image');

const app = express();
const PORT = process.env.PORT || 3456;

// ---------- 配置 ----------
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const FETCH_TIMEOUT = 10000;

// 卡片数据缓存（内存）
const cardStore = new Map();
const CACHE_TTL = 60 * 60 * 1000; // 1小时

// 清理过期卡片
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of cardStore) {
    if (now - val.time > CACHE_TTL) cardStore.delete(key);
  }
}, 10 * 60 * 1000);

// ---------- 中间件 ----------
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '10mb' }));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// ---------- 工具 ----------
function getBaseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  const proto = req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function generateId(url) {
  return crypto.createHash('md5').update(url).digest('hex').slice(0, 12);
}

function escHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ===================== 元数据提取 =====================

function extractMeta(html, requestUrl) {
  const $ = cheerio.load(html);
  const meta = { title: '', description: '', image: '', icon: '', siteName: '', url: requestUrl };

  meta.title = $('meta[property="og:title"]').attr('content')
    || $('meta[name="twitter:title"]').attr('content')
    || $('title').text()
    || '';

  meta.description = $('meta[property="og:description"]').attr('content')
    || $('meta[name="twitter:description"]').attr('content')
    || $('meta[name="description"]').attr('content')
    || '';

  let img = $('meta[property="og:image"]').attr('content')
    || $('meta[name="twitter:image"]').attr('content')
    || '';
  if (img && !img.startsWith('http')) { try { img = new URL(img, requestUrl).href; } catch {} }
  meta.image = img;

  let icon = $('link[rel="icon"]').attr('href')
    || $('link[rel="shortcut icon"]').attr('href')
    || '';
  if (icon && !icon.startsWith('http')) { try { icon = new URL(icon, requestUrl).href; } catch {} }
  if (!icon) { try { icon = new URL('/favicon.ico', requestUrl).href; } catch {} }
  meta.icon = icon;

  meta.siteName = $('meta[property="og:site_name"]').attr('content')
    || new URL(requestUrl).hostname;

  meta.url = $('meta[property="og:url"]').attr('content') || requestUrl;

  return meta;
}

// ===================== 路由 =====================

// 首页（前端工具）
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 抓取元数据 API
app.get('/api/fetch', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).json({ error: '请提供链接' });

  let fetchUrl = targetUrl.trim();
  if (!/^https?:\/\//i.test(fetchUrl)) fetchUrl = 'https://' + fetchUrl;

  try {
    const response = await axios.get(fetchUrl, {
      timeout: FETCH_TIMEOUT,
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      maxRedirects: 5,
      responseType: 'text',
    });
    const meta = extractMeta(response.data, fetchUrl);
    res.json({ success: true, meta });
  } catch (err) {
    console.error('Fetch error:', err.message);
    res.json({
      success: true,
      meta: {
        title: targetUrl,
        description: '',
        image: '',
        icon: '',
        siteName: new URL(fetchUrl).hostname,
        url: fetchUrl,
      },
      warning: '抓取失败: ' + err.message,
    });
  }
});

// 生成并发布卡片
app.post('/api/publish-card', async (req, res) => {
  const { meta } = req.body;
  if (!meta || !meta.url) return res.status(400).json({ error: '缺少 meta 参数' });

  try {
    const id = generateId(meta.url);

    // 生成卡片图片
    const pngBuffer = await generateCardImage(meta, meta.url);

    // 生成 OG 卡片页面 HTML
    const baseUrl = getBaseUrl(req);
    const cardImageUrl = `${baseUrl}/card-image/${id}.png`;
    const cardHtml = buildCardPage(meta, cardImageUrl);

    // 缓存
    cardStore.set(id, {
      meta,
      html: cardHtml,
      image: pngBuffer,
      time: Date.now(),
    });

    const cardUrl = `${baseUrl}/card/${id}`;

    res.json({
      success: true,
      cardUrl,
      cardImageUrl,
      imageId: id,
    });
  } catch (err) {
    console.error('Publish error:', err.message);
    res.status(500).json({ error: '生成失败: ' + err.message });
  }
});

// 卡片页面（带 OG 标签，供微信爬虫读取）
app.get('/card/:id', (req, res) => {
  const id = req.params.id;
  const cached = cardStore.get(id);

  if (!cached) return res.status(404).send('卡片已过期，请重新生成');

  res.send(cached.html);
});

// 卡片图片
app.get('/card-image/:id.png', (req, res) => {
  const id = req.params.id.replace(/\.png$/, '');
  const cached = cardStore.get(id);

  if (cached && cached.image) {
    res.set({
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600',
      'Content-Length': cached.image.length,
    });
    return res.send(cached.image);
  }

  res.status(404).send('图片已过期');
});

// 状态检查
app.get('/api/status', (req, res) => {
  res.json({
    running: true,
    cards: cardStore.size,
    port: PORT,
  });
});

// ===================== 卡片页面构建 =====================

function buildCardPage(meta, imgUrl) {
  const title = escHtml(meta.title || '链接分享');
  const desc = escHtml((meta.description || '').slice(0, 300));
  const ogUrl = escHtml(meta.url);
  const site = escHtml(meta.siteName || '');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta property="og:title" content="${title}" />
<meta property="og:description" content="${desc}" />
<meta property="og:image" content="${imgUrl}" />
<meta property="og:url" content="${ogUrl}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${site}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${title}" />
<meta name="twitter:description" content="${desc}" />
<meta name="twitter:image" content="${imgUrl}" />
<meta http-equiv="refresh" content="0;url=${ogUrl}" />
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#f0f2f5;display:flex;justify-content:center;align-items:center;min-height:100vh;padding:20px}
.wrap{max-width:420px;width:100%}
.card{background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.12)}
.card img{width:100%;display:block}
.body{padding:20px 24px}
h1{font-size:20px;color:#1a1a2e;margin:0 0 8px}
p{font-size:14px;color:#666;line-height:1.6;margin:0 0 16px}
.btn{display:block;padding:13px;background:#07c160;color:#fff;text-align:center;border-radius:12px;text-decoration:none;font-size:16px;font-weight:500}
.footer{text-align:center;margin-top:12px;font-size:12px;color:#bbb}
</style>
</head>
<body>
<div class="wrap">
<div class="card">
<img src="${imgUrl}" alt="${title}" />
<div class="body">
<h1>${title}</h1>
${desc ? `<p>${desc}</p>` : ''}
<a class="btn" href="${ogUrl}">打开原网页</a>
</div>
</div>
<div class="footer">${site}</div>
</div>
</body>
</html>`;
}

// ===================== 启动 =====================

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ✦ 微信卡片工具 ✦`);
  console.log(`  ─────────────────────`);
  console.log(`  地址: http://localhost:${PORT}`);
  console.log(`  状态: http://localhost:${PORT}/api/status`);
  console.log(`  ─────────────────────`);
  console.log(`  部署到 Render/Railway 后即可在任何设备使用`);
  console.log(`  按 Ctrl+C 停止\n`);
});
