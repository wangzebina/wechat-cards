/* =============================================
   微信卡片工具 v2 - 前端逻辑
   支持生成卡片图片并下载，复制公网卡片链接
   ============================================= */

let currentResult = null;
const HISTORY_KEY = 'wechat_card_history';
const THEME_KEY = 'wechat_card_theme';

const $ = id => document.getElementById(id);
const urlInput = $('urlInput');
const fetchBtn = $('fetchBtn');
const errorBox = $('errorBox');
const loading = $('loading');
const result = $('result');
const qrSection = $('qrSection');

// ---------- 初始化 ----------
document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  loadHistory();

  urlInput.addEventListener('keydown', e => { if (e.key === 'Enter') fetchMeta(); });
  urlInput.addEventListener('input', () => { errorBox.style.display = 'none'; });

  let pasteTimer;
  urlInput.addEventListener('paste', () => {
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(() => { if (urlInput.value.trim()) fetchMeta(); }, 300);
  });
});

// ---------- 主题 ----------
function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const newTheme = isDark ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', newTheme);
  localStorage.setItem(THEME_KEY, newTheme);
  document.getElementById('themeToggle').textContent = isDark ? '🌙' : '☀️';
}

function loadTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeToggle').textContent = saved === 'dark' ? '☀️' : '🌙';
}

// ---------- 核心: 抓取元数据 ----------
async function fetchMeta() {
  const url = urlInput.value.trim();
  if (!url) { showError('请输入网页链接'); urlInput.focus(); return; }

  if (!/^https?:\/\//i.test(url)) {
    urlInput.value = 'https://' + url;
  }

  setLoading(true);
  hideError();

  try {
    const res = await fetch('/api/fetch?url=' + encodeURIComponent(urlInput.value));
    const data = await res.json();

    if (!data.success) {
      showError(data.error || '抓取失败');
      setLoading(false);
      return;
    }

    currentResult = data;
    renderResult(data);
    loadHistory();
    setLoading(false);

    if (data.warning) showError(data.warning);

  } catch (err) {
    showError('网络错误：' + err.message);
    setLoading(false);
  }
}

// ---------- 渲染结果 ----------
function renderResult(data) {
  const { meta, cardUrl, cardImageUrl, qr, publicUrl } = data;

  // === 卡片预览 ===
  const previewImg = $('previewImg');
  const imgPlaceholder = $('imgPlaceholder');

  if (meta.image) {
    previewImg.src = meta.image;
    previewImg.onload = () => { previewImg.classList.add('loaded'); imgPlaceholder.style.display = 'none'; };
    previewImg.onerror = () => { previewImg.classList.remove('loaded'); imgPlaceholder.style.display = 'flex'; };
    imgPlaceholder.style.display = 'none';
  } else {
    previewImg.classList.remove('loaded');
    imgPlaceholder.style.display = 'flex';
  }

  $('previewSite').textContent = meta.siteName || new URL(meta.url).hostname;
  $('previewTitle').textContent = meta.title || '无标题';
  $('previewDesc').textContent = meta.description || '暂无描述';

  // === 生成的卡片图片预览 ===
  const generatedImgWrap = $('generatedImgWrap');
  const generatedImg = $('generatedImg');
  if (cardImageUrl) {
    generatedImg.src = cardImageUrl;
    generatedImgWrap.style.display = 'block';

    // 下载卡片图片
    const downloadBtn = $('downloadCardImg');
    downloadBtn.style.display = 'flex';
    downloadBtn.href = cardImageUrl;
    downloadBtn.download = 'card-' + (meta.title || 'link').slice(0, 30).replace(/[^\w一-鿿]/g, '_') + '.png';

    // 复制卡片图片（把图片URL复制出来用）
    const copyImgBtn = $('copyCardImgUrl');
    if (copyImgBtn) {
      copyImgBtn.style.display = 'inline-flex';
      copyImgBtn.onclick = () => copyText(cardImageUrl, '卡片图片链接已复制！微信中打开可直接显示图片');
    }
  } else {
    generatedImgWrap.style.display = 'none';
    if ($('downloadCardImg')) $('downloadCardImg').style.display = 'none';
  }

  // === 操作栏 ===
  // 复制卡片链接（微信卡片页）
  const copyCardLinkBtn = $('copyCardLink');
  copyCardLinkBtn.onclick = () => copyText(cardUrl, '✅ 卡片链接已复制！发到微信将显示为富卡片');

  // 保存二维码
  const downloadQrBtn = $('downloadQrBtn');
  downloadQrBtn.onclick = () => {
    if (!qr) return;
    const link = document.createElement('a');
    link.download = 'qr-code.png';
    link.href = qr;
    link.click();
    showToast('✓ 二维码已保存');
  };

  // 打开卡片页
  const openCardBtn = $('openCardBtn');
  openCardBtn.onclick = () => window.open(cardUrl, '_blank');

  // === 公网状态提示 ===
  const publicStatus = $('publicStatus');
  if (publicUrl) {
    publicStatus.innerHTML = `
      <div class="status-badge status-ok">✅ 公网可用</div>
      <div class="public-url-display">
        <span class="public-url-label">卡片链接:</span>
        <code class="public-url-code">${cardUrl}</code>
        <button class="btn-mini" onclick="copyText('${cardUrl}', '已复制卡片链接')">复制</button>
      </div>
    `;
  } else {
    publicStatus.innerHTML = `
      <div class="status-badge status-warn">⚠ 仅局域网可用</div>
      <div class="public-url-display">
        <span style="font-size:12px;color:var(--text-tertiary)">
          未检测到 ngrok 公网隧道，卡片链接仅在局域网内可用。<br>
          微信服务器无法访问到本机，将显示为纯链接而非卡片。
        </span>
      </div>
    `;
  }

  // === 元数据详情 ===
  $('metaTitle').textContent = meta.title || '-';
  $('metaDesc').textContent = meta.description || '-';
  $('metaSite').textContent = meta.siteName || '-';
  $('metaUrl').textContent = meta.url;
  $('metaUrl').onclick = () => { window.open(meta.url, '_blank'); };
  $('metaImg').textContent = meta.image || '无';
  $('metaImg').onclick = () => { if (meta.image) window.open(meta.image, '_blank'); };
  $('metaCardUrl').textContent = cardUrl;
  $('metaCardUrl').onclick = () => copyText(cardUrl, '卡片链接已复制');

  // === 二维码 ===
  if (qr) {
    $('qrImg').src = qr;
    qrSection.style.display = 'block';
  } else {
    qrSection.style.display = 'none';
  }

  // 显示结果区
  result.style.display = 'block';
  result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- 展开/收起元数据 ----------
function toggleMeta() {
  const content = $('metaContent');
  const arrow = $('metaArrow');
  const isOpen = content.style.display !== 'none';
  content.style.display = isOpen ? 'none' : 'block';
  arrow.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(180deg)';
}

// ---------- 历史记录 ----------
function saveToHistory(meta, cardUrl) {
  let history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  history.unshift({
    title: meta.title || '无标题',
    url: meta.url,
    image: meta.image || '',
    siteName: meta.siteName || '',
    cardUrl: cardUrl,
    time: Date.now(),
  });
  const seen = new Set();
  history = history.filter(item => { const k = item.url; if (seen.has(k)) return false; seen.add(k); return true; });
  history = history.slice(0, 20);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

function loadHistory() {
  const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  const list = $('historyList');
  const section = $('historySection');
  if (history.length === 0) { section.style.display = 'none'; return; }
  section.style.display = 'block';
  list.innerHTML = history.map(item => {
    const timeStr = formatTime(item.time);
    const imgHtml = item.image
      ? `<img class="history-item-img" src="${item.image}" onerror="this.style.display='none'" />`
      : `<div class="history-item-img" style="display:flex;align-items:center;justify-content:center;font-size:20px;color:var(--text-tertiary)">🔗</div>`;
    return `<div class="history-item" onclick="restoreHistory(${encodeURIComponent(JSON.stringify(item).replace(/'/g, "\\'"))})">
      ${imgHtml}
      <div class="history-item-info">
        <div class="history-item-title">${item.title || '无标题'}</div>
        <div class="history-item-url">${item.url || ''}</div>
      </div>
      <div class="history-item-time">${timeStr}</div>
    </div>`;
  }).join('');
  if (currentResult) saveToHistory(currentResult.meta, currentResult.cardUrl);
}

function restoreHistory(item) {
  if (typeof item === 'string') item = JSON.parse(item);
  urlInput.value = item.url;
  fetchMeta();
}

function clearHistory() {
  localStorage.removeItem(HISTORY_KEY);
  loadHistory();
  showToast('已清空历史记录');
}

// ---------- 工具函数 ----------
function setLoading(isLoading) {
  if (isLoading) {
    fetchBtn.disabled = true;
    fetchBtn.querySelector('.btn-text').style.display = 'none';
    fetchBtn.querySelector('.btn-spinner').style.display = 'block';
    loading.style.display = 'block';
    result.style.display = 'none';
    errorBox.style.display = 'none';
  } else {
    fetchBtn.disabled = false;
    fetchBtn.querySelector('.btn-text').style.display = 'inline';
    fetchBtn.querySelector('.btn-spinner').style.display = 'none';
    loading.style.display = 'none';
  }
}

function showError(msg) { errorBox.textContent = msg; errorBox.style.display = 'block'; }
function hideError() { errorBox.style.display = 'none'; }

function showToast(msg) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2500);
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('✓ ' + (successMsg || '已复制'));
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('✓ ' + (successMsg || '已复制')); }
    catch { showToast('复制失败，请手动复制'); }
    document.body.removeChild(ta);
  }
}

function formatTime(ts) {
  const now = Date.now();
  const diff = now - ts;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前';
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

// 覆写 renderResult 以保存历史
const _origRenderResult = renderResult;
renderResult = function(data) {
  _origRenderResult(data);
  saveToHistory(data.meta, data.cardUrl);
};
