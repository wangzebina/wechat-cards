/**
 * 微信卡片图片生成器
 * 使用 sharp + SVG 生成精美的卡片分享图
 */

const sharp = require('sharp');
const crypto = require('crypto');

// 色彩配置
const COLORS = {
  bg: '#f0f2f5',
  cardBg: '#ffffff',
  site: '#999999',
  title: '#1a1a2e',
  desc: '#666666',
  border: '#e8e8e8',
  accent: '#07c160',
};

/**
 * 生成卡片的 SVG 模板
 */
function buildCardSVG({ title, description, image, siteName, icon, qrDataUrl, url }) {
  const W = 600;  // 卡片宽
  const IMG_H = 314; // 图片高 (600/1.91)
  const PAD = 24;
  const TITLE_Y = IMG_H + 28;
  const DESC_Y = TITLE_Y + 52;
  const SITE_Y = DESC_Y + 42;
  const TOTAL_H = SITE_Y + 40;
  const CARD_R = 16; // 圆角

  const safeTitle = escapeSVG(title || '链接分享');
  const safeDesc = escapeSVG((description || '').slice(0, 120) || '点击查看原文');
  const safeSite = escapeSVG(siteName || '');
  const safeUrl = escapeSVG(url || '');

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${TOTAL_H + 40}" viewBox="0 0 ${W} ${TOTAL_H + 40}">
    <defs>
      <clipPath id="imgClip">
        <rect x="0" y="0" width="${W}" height="${IMG_H}" rx="${CARD_R}" ry="${CARD_R}" />
      </clipPath>
      <clipPath id="imgClipTop">
        <rect x="0" y="0" width="${W}" height="${IMG_H}" />
      </clipPath>
      <linearGradient id="shadow" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="rgba(0,0,0,0.06)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0.02)"/>
      </linearGradient>
    </defs>

    <!-- 背景 -->
    <rect x="0" y="0" width="${W}" height="${TOTAL_H + 40}" fill="${COLORS.bg}" rx="0" />

    <!-- 卡片阴影 -->
    <rect x="12" y="12" width="${W - 24}" height="${TOTAL_H - 12}" rx="${CARD_R}" fill="rgba(0,0,0,0.04)" />
    <rect x="8" y="10" width="${W - 16}" height="${TOTAL_H - 8}" rx="${CARD_R}" fill="rgba(0,0,0,0.02)" />

    <!-- 卡片主体 -->
    <rect x="0" y="0" width="${W}" height="${TOTAL_H}" rx="${CARD_R}" fill="${COLORS.cardBg}" />`;

  // 封面图
  if (image) {
    svg += `
    <g clip-path="url(#imgClip)">
      <image href="${escapeSVG(image)}" x="0" y="0" width="${W}" height="${IMG_H}" preserveAspectRatio="xMidYMid slice" />
      <!-- 顶部渐变遮罩 -->
      <rect x="0" y="0" width="${W}" height="80" fill="url(#shadow)" opacity="0.3" />
    </g>`;
  } else {
    // 无图占位
    svg += `
    <rect x="0" y="0" width="${W}" height="${IMG_H}" fill="#e8e8e8" rx="${CARD_R}" />
    <text x="${W / 2}" y="${IMG_H / 2 + 8}" text-anchor="middle" font-size="18" fill="#bbb" font-family="sans-serif">🔗</text>`;
  }

  // 标题 - 最多两行，用tspan模拟
  const titleLines = wrapText(safeTitle, 36, W - PAD * 2 - 40);
  svg += `
    <text x="${PAD}" y="${TITLE_Y}" font-size="22" font-weight="700" fill="${COLORS.title}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif">
      ${titleLines.map((line, i) => `<tspan x="${PAD}" dy="${i === 0 ? 0 : 32}">${line}</tspan>`).join('')}
    </text>`;

  // 描述 - 最多两行
  const descLines = wrapText(safeDesc, 38, W - PAD * 2 - 40);
  svg += `
    <text x="${PAD}" y="${DESC_Y}" font-size="15" fill="${COLORS.desc}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif">
      ${descLines.map((line, i) => `<tspan x="${PAD}" dy="${i === 0 ? 0 : 24}">${line}</tspan>`).join('')}
    </text>`;

  // 分隔线
  svg += `
    <line x1="${PAD}" y1="${SITE_Y - 12}" x2="${W - PAD}" y2="${SITE_Y - 12}" stroke="${COLORS.border}" stroke-width="1" />`;

  // 站点图标 + 名称
  if (icon) {
    svg += `
    <image href="${escapeSVG(icon)}" x="${PAD}" y="${SITE_Y}" width="18" height="18" rx="4" />`;
    svg += `
    <text x="${PAD + 26}" y="${SITE_Y + 14}" font-size="13" fill="${COLORS.site}" font-family="sans-serif">${safeSite}</text>`;
  } else {
    svg += `
    <text x="${PAD}" y="${SITE_Y + 14}" font-size="13" fill="${COLORS.site}" font-family="sans-serif">🔗 ${safeSite}</text>`;
  }

  // 右下角小网址
  const displayUrl = safeUrl.replace(/^https?:\/\//, '').slice(0, 35);
  svg += `
    <text x="${W - PAD}" y="${SITE_Y + 14}" text-anchor="end" font-size="12" fill="#bbb" font-family="sans-serif">${escapeSVG(displayUrl)}</text>`;

  svg += `</svg>`;
  return svg;
}

/**
 * 生成卡片图片并返回 PNG 的 Buffer
 */
async function generateCardImage(meta, url) {
  const svg = buildCardSVG({
    title: meta.title,
    description: meta.description,
    image: meta.image,
    siteName: meta.siteName,
    icon: meta.icon,
    url: url || meta.url,
  });

  // 使用 sharp 将 SVG 渲染为 PNG
  const pngBuffer = await sharp(Buffer.from(svg))
    .png()
    .toBuffer();

  return pngBuffer;
}

/**
 * 根据内容生成唯一 ID（用于缓存/URL）
 */
function generateImageId(url) {
  return crypto.createHash('md5').update(url).digest('hex').slice(0, 12);
}

/**
 * SVG 文本换行
 */
function wrapText(text, charsPerLine, maxWidth) {
  const lines = [];
  let current = '';

  for (const char of text) {
    if (char === '\n') {
      lines.push(current || ' ');
      current = '';
      if (lines.length >= 2) break;
      continue;
    }

    // 粗略估计中文字符占2个宽度
    const currentWidth = [...current].reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 2 : 1), 0);
    const charWidth = char.charCodeAt(0) > 127 ? 2 : 1;

    if (currentWidth + charWidth > charsPerLine) {
      lines.push(current);
      if (lines.length >= 2) break;
      current = char;
    } else {
      current += char;
    }
  }

  if (current && lines.length < 2) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [' '];
}

/**
 * SVG 转义
 */
function escapeSVG(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

module.exports = { generateCardImage, generateImageId, buildCardSVG };
