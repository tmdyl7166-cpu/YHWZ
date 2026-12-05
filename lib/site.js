'use strict';
const { all, get, getSettings } = require('./db');

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHtml(v) {
  // rich text is authored by authenticated admins only; strip scripts / handlers defensively
  return String(v || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

function url(v, fallback = '#') {
  const s = String(v || '').trim();
  if (!s) return fallback;
  if (/^javascript:/i.test(s)) return fallback;
  return esc(s);
}

function fmtDate(iso) {
  if (!iso) return '';
  return String(iso).slice(0, 10);
}

function buildNav() {
  const columns = all('SELECT * FROM columns WHERE visible=1 AND (parent_id IS NULL OR parent_id=0) ORDER BY sort_order, id');
  return columns.map((c) => {
    const page = get('SELECT slug FROM pages WHERE column_id=? AND status=\'published\' ORDER BY is_home DESC, sort_order, id LIMIT 1', c.id);
    const href = page ? `/p/${page.slug}` : `/c/${c.slug}`;
    return { ...c, href };
  });
}

// 把主题色按比例调暗，用于 hover；非法色值直接回落到原色
function darken(hex, ratio = 0.18) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.round(v * (1 - ratio))));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function layout({ title, description, keywords, canonical, settings, bodyClass = '', content, pageSlug = '' }) {
  const nav = buildNav();
  const navHtml = nav
    .map((c) => `<a class="nav-link${pageSlug === c.slug ? ' is-active' : ''}" href="${esc(c.href)}">${esc(c.name)}</a>`)
    .join('');
  const seoTitle = title ? `${title} · ${settings.site_name}` : settings.seo_title || settings.site_name;
  const logo = settings.logo_url
    ? `<img class="logo-img" src="${url(settings.logo_url)}" alt="${esc(settings.site_name)}">`
    : `<span class="logo-mark">${esc((settings.logo_text || settings.site_name || 'M').slice(0, 1))}</span><span class="logo-text">${esc(settings.logo_text || settings.site_name)}</span>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(seoTitle)}</title>
<meta name="description" content="${esc(description || settings.seo_description || '')}">
<meta name="keywords" content="${esc(keywords || settings.seo_keywords || '')}">
<meta property="og:title" content="${esc(seoTitle)}">
<meta property="og:description" content="${esc(description || settings.seo_description || '')}">
<meta property="og:type" content="website">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/site.css">
<style>:root{--brand:${esc(settings.theme_color || '#1a56ff')};--brand-dark:${esc(darken(settings.theme_color || '#1a56ff'))}}</style>
</head>
<body class="${esc(bodyClass)}">
<header class="site-header" id="siteHeader">
  <div class="container header-inner">
    <a class="logo" href="/">${logo}</a>
    <nav class="nav" id="siteNav">${navHtml}<a class="nav-link nav-mobile" href="/support">Support</a><a class="nav-link nav-mobile" href="/account">My account</a></nav>
    <div class="header-actions">
      <a class="btn btn-primary btn-sm" href="/member/register">Apply for membership</a>
      <button class="nav-toggle" id="navToggle" aria-label="Menu"><span></span><span></span><span></span></button>
    </div>
  </div>
</header>
${renderDownloadBanner(settings)}
${renderNewsTicker()}
<main id="main">${content}</main>
<footer class="site-footer">
  <div class="container footer-grid">
    <div class="footer-brand">
      <div class="logo logo-light"><span class="logo-mark">${esc((settings.logo_text || settings.site_name || 'M').slice(0, 1))}</span><span class="logo-text">${esc(settings.logo_text || settings.site_name)}</span></div>
      <p>${esc(settings.footer_text || '')}</p>
    </div>
    <div class="footer-links">
      <h4>Explore</h4>
      <a href="/p/meetups">Gatherings</a>
      <a href="/p/meetup-coffee">Salons</a>
      <a href="/p/meetup-hike">Morning walks</a>
    </div>
    <div class="footer-links">
      <h4>About</h4>
      <a href="/p/about">About the Club</a>
      <a href="/support">Support</a>
      <a href="/account">My account</a>
    </div>
    <div class="footer-contact">
      <h4>Contact</h4>
      <p>${esc(settings.contact_address || '')}</p>
      <button type="button" class="pw-contact-link" data-contact-open>${esc(settings.contact_modal_link_label || 'Speak with a private advisor')}</button>
    </div>
  </div>
  <div class="container footer-bottom">
    <span>${esc(settings.copyright || '')}</span>
    <span>${esc(settings.icp || '')}</span>
  </div>
</footer>
${renderFloating()}
${renderContactModal(settings)}
<script src="/analytics.js" defer></script>
<script src="/news-ticker.js" defer></script>
<script src="/site.js" defer></script>
</body>
</html>`;
}

function renderNewsTicker() {
  return '<aside class="happy-ticker" id="happyNewsTicker" hidden aria-live="polite"><span class="happy-ticker-label">Club news</span><span class="happy-ticker-message" data-happy-news></span></aside>';
}

function renderButtons(buttons) {
  if (!Array.isArray(buttons) || !buttons.length) return '';
  return `<div class="hero-actions">${buttons
    .map((b) => `<a class="btn ${b.variant === 'ghost' ? 'btn-ghost' : 'btn-primary'}" href="${url(b.url)}" target="${b.target === '_blank' ? '_blank' : '_self'}" rel="noopener">${esc(b.label)}</a>`)
    .join('')}</div>`;
}

// 私密联系弹窗：联系方式由后台「系统设置 → 联系方式」维护，前台所有页面共用
function renderContactModal(settings) {
  const title = settings.contact_modal_title || 'Speak with your private advisor';
  const lead = settings.contact_modal_lead || '';
  const body = settings.contact_modal_body || '';
  const note = settings.contact_modal_note || '';
  const linkUrl = settings.contact_modal_link_url || '';
  return `<div class="modal modal-pw" id="contactModal" hidden>
    <div class="modal-mask" data-close></div>
    <div class="modal-card pw-card" role="dialog" aria-modal="true" aria-labelledby="contactModalTitle">
      <button class="modal-x pw-x" data-close aria-label="Close">×</button>
      <div class="modal-body pw-body">
        <p class="pw-kicker">${esc(settings.site_full_name || settings.site_name || '')}</p>
        <h3 id="contactModalTitle">${esc(title)}</h3>
        ${lead ? `<p class="pw-lead">${esc(lead)}</p>` : ''}
        ${body ? `<div class="pw-copy">${safeHtml(body)}</div>` : ''}
        ${note ? `<p class="pw-note">${esc(note)}</p>` : ''}
        ${linkUrl ? `<a class="btn pw-btn" href="${url(linkUrl)}" target="_blank" rel="noopener">${esc(settings.contact_modal_link_label || 'Speak with a private advisor')}</a>` : ''}
      </div>
    </div>
  </div>`;
}

function renderBannerBlock(props) {
  const banners = all('SELECT * FROM banners WHERE visible=1 AND position=? ORDER BY sort_order, id', 'home');
  if (!banners.length) return '';
  const slides = banners
    .map(
      (b, i) => `<div class="slide${i === 0 ? ' is-active' : ''}" data-slide="${i}" style="background-image:url('${url(b.image_url, '')}')">
        <div class="slide-mask"></div>
        <div class="container slide-inner">
          <h1 class="hero-title">${esc(b.title)}</h1>
          <p class="hero-sub">${esc(b.subtitle)}</p>
          ${b.link_url ? `<a class="btn btn-primary" href="${url(b.link_url)}" target="${b.link_target === '_blank' ? '_blank' : '_self'}">Learn more</a>` : ''}
        </div>
      </div>`
    )
    .join('');
  const dots = banners.map((_, i) => `<button class="dot${i === 0 ? ' is-active' : ''}" data-goto="${i}" aria-label="Slide ${i + 1}"></button>`).join('');
  return `<section class="banner-block"><div class="slides">${slides}</div><div class="dots">${dots}</div></section>`;
}

function renderBlock(block) {
  const p = block.props || {};
  switch (block.type) {
    case 'hero': {
      const h = p.height === 'medium' ? 'hero-medium' : p.height === 'small' ? 'hero-small' : 'hero-large';
      const align = p.align === 'center' ? 'hero-center' : '';
      const overlay = typeof p.overlay === 'number' ? p.overlay : 0.55;
      return `<section class="hero ${h} ${align}" style="background-image:url('${url(p.image, '')}')">
        <div class="hero-mask" style="opacity:${overlay}"></div>
        <div class="container hero-inner">
          <h1 class="hero-title">${esc(p.title)}</h1>
          ${p.subtitle ? `<p class="hero-sub">${esc(p.subtitle)}</p>` : ''}
          ${renderButtons(p.buttons)}
        </div>
      </section>`;
    }
    case 'banner':
      return renderBannerBlock(p);
    case 'heading':
      return `<section class="section section-heading"><div class="container ${p.align === 'center' ? 'text-center' : ''}">
        <h2 class="section-title">${esc(p.title)}</h2>
        ${p.subtitle ? `<p class="section-sub">${esc(p.subtitle)}</p>` : ''}
      </div></section>`;
    case 'richText':
      return `<section class="section"><div class="container prose">${safeHtml(p.html)}</div></section>`;
    case 'cards': {
      const cols = Number(p.columns) || 3;
      const items = (p.items || [])
        .map(
          (it) => `<article class="card reveal">
            ${it.image ? `<div class="card-media"><img src="${url(it.image, '')}" alt="${esc(it.title)}" loading="lazy"></div>` : ''}
            <div class="card-body">
              <h3>${esc(it.title)}</h3>
              <p>${esc(it.desc)}</p>
              ${it.link ? `<a class="card-link" href="${url(it.link)}">${esc(it.linkText || 'Learn more')}<span>→</span></a>` : ''}
            </div>
          </article>`
        )
        .join('');
      return `<section class="section"><div class="container">
        ${p.title ? `<div class="section-head"><h2 class="section-title">${esc(p.title)}</h2>${p.subtitle ? `<p class="section-sub">${esc(p.subtitle)}</p>` : ''}</div>` : ''}
        <div class="cards cards-${cols}">${items}</div>
      </div></section>`;
    }
    case 'imageText': {
      const html = safeHtml(p.html);
      return `<section class="section"><div class="container split ${p.side === 'left' ? 'split-reverse' : ''}">
        <div class="split-media reveal"><img src="${url(p.image, '')}" alt="${esc(p.title)}" loading="lazy"></div>
        <div class="split-body">
          <h2 class="section-title">${esc(p.title)}</h2>
          <div class="prose">${html}</div>
          ${p.buttonLabel ? `<a class="btn btn-outline" href="${url(p.buttonUrl)}">${esc(p.buttonLabel)}</a>` : ''}
        </div>
      </div></section>`;
    }
    case 'stats':
      return `<section class="section stats-section"><div class="container stats">${(p.items || [])
        .map((it) => `<div class="stat"><div class="stat-value">${esc(it.value)}</div><div class="stat-label">${esc(it.label)}</div></div>`)
        .join('')}</div></section>`;
    case 'gallery':
      return `<section class="section"><div class="container">
        ${p.title ? `<div class="section-head"><h2 class="section-title">${esc(p.title)}</h2></div>` : ''}
        <div class="gallery">${(p.images || [])
          .map((im) => `<figure class="gallery-item"><img src="${url(im.url, '')}" alt="${esc(im.alt || '')}" loading="lazy"></figure>`)
          .join('')}</div>
      </div></section>`;
    case 'video': {
      const src = url(p.url, '');
      return `<section class="section"><div class="container">
        ${p.title ? `<div class="section-head"><h2 class="section-title">${esc(p.title)}</h2>${p.desc ? `<p class="section-sub">${esc(p.desc)}</p>` : ''}</div>` : ''}
        <div class="video-card" data-video="${esc(src)}" ${p.autoplay ? 'data-autoplay="1"' : ''} ${p.loop ? 'data-loop="1"' : ''}>
          <img class="video-poster" src="${url(p.cover, '')}" alt="${esc(p.title)}" loading="lazy">
          <button class="video-play" aria-label="Play video"><span></span></button>
          <video class="video-el" playsinline ${p.muted ? 'muted' : ''} ${p.loop ? 'loop' : ''} ${p.autoplay ? 'autoplay' : ''} preload="none"></video>
        </div>
      </div></section>`;
    }
    case 'newsList': {
      const col = get('SELECT * FROM columns WHERE slug=?', p.columnSlug || 'news');
      if (!col) return '';
      const limit = Number(p.limit) || 3;
      const rows = all(
        "SELECT * FROM pages WHERE column_id=? AND status='published' AND slug<>? ORDER BY created_at DESC LIMIT ?",
        col.id, col.slug, limit
      );
      const items = rows
        .map(
          (r) => `<a class="news-row reveal${r.cover_url ? ' has-thumb' : ''}" href="/p/${esc(r.slug)}">
            ${r.cover_url ? `<span class="news-thumb"><img src="${url(r.cover_url)}" alt="${esc(r.title)}" loading="lazy"></span>` : ''}
            <div class="news-date">${fmtDate(r.published_at || r.created_at)}</div>
            <div class="news-main"><h3>${esc(r.title)}</h3><p>${esc(r.summary)}</p></div>
            <span class="news-arrow">→</span>
          </a>`
        )
        .join('');
      return `<section class="section"><div class="container">
        ${p.title ? `<div class="section-head"><h2 class="section-title">${esc(p.title)}</h2>${p.subtitle ? `<p class="section-sub">${esc(p.subtitle)}</p>` : ''}</div>` : ''}
        <div class="news-list">${items || '<p class="empty">Nothing published yet.</p>'}</div>
        <div class="section-more"><a class="btn btn-outline" href="/p/${esc(col.slug)}">View all</a></div>
      </div></section>`;
    }
    case 'contact':
      return `<section class="section"><div class="container contact-grid">
        <div class="contact-card"><span class="contact-label">Address</span><p>${esc(p.address)}</p></div>
        <div class="contact-card"><span class="contact-label">Phone</span><p><a href="tel:${esc(p.phone)}">${esc(p.phone)}</a></p></div>
        <div class="contact-card"><span class="contact-label">Email</span><p><a href="mailto:${esc(p.email)}">${esc(p.email)}</a></p></div>
        <div class="contact-card"><span class="contact-label">Hours</span><p>${esc(p.hours)}</p></div>
      </div></section>`;
    case 'form':
      return `<section class="section"><div class="container">${renderForm(p)}</div></section>`;
    case 'buttons':
      return `<section class="section"><div class="container text-center">${renderButtons(p.items)}</div></section>`;
    case 'carousel': {
      const items = p.items || [];
      if (!items.length) return '';
      const interval = Number(p.interval) || 5;
      return `<section class="section"><div class="container">
        <div class="carousel" data-interval="${interval}">
          ${items
            .map(
              (it, i) => `<a class="carousel-slide${i === 0 ? ' is-active' : ''}" href="${url(it.link)}">
                <img src="${url(it.image, '')}" alt="${esc(it.title)}">
                ${it.title ? `<span class="carousel-caption">${esc(it.title)}</span>` : ''}
              </a>`
            )
            .join('')}
          <div class="carousel-dots">${items.map((_, i) => `<button data-cgoto="${i}" class="${i === 0 ? 'is-active' : ''}" aria-label="Slide ${i + 1}"></button>`).join('')}</div>
        </div>
      </div></section>`;
    }
    case 'grid': {
      const cols = Number(p.columns) || 4;
      const items = (p.items || [])
        .map((it) => {
          const icon = it.icon
            ? /^\//.test(it.icon) || /^https?:/i.test(it.icon)
              ? `<img src="${url(it.icon, '')}" alt="${esc(it.title)}" loading="lazy">`
              : ENTRY_ICON[it.icon]
                ? `<svg viewBox="0 0 24 24" aria-hidden="true">${ENTRY_ICON[it.icon]}</svg>`
                : `<span class="entry-emoji">${esc(it.icon)}</span>`
            : `<svg viewBox="0 0 24 24" aria-hidden="true">${ENTRY_ICON.user}</svg>`;
          return `<a class="entry" href="${url(it.link)}">
            ${it.badge ? `<span class="entry-badge">${esc(it.badge)}</span>` : ''}
            <span class="entry-icon">${icon}</span>
            <b class="entry-title">${esc(it.title)}</b>
            ${it.desc ? `<span class="entry-desc">${esc(it.desc)}</span>` : ''}
          </a>`;
        })
        .join('');
      return `<section class="section entry-section"><div class="container">
        ${p.title ? `<div class="section-head"><h2 class="section-title">${esc(p.title)}</h2>${p.subtitle ? `<p class="section-sub">${esc(p.subtitle)}</p>` : ''}</div>` : ''}
        <div class="entry-grid entry-cols-${cols}">${items}</div>
      </div></section>`;
    }
    default:
      return '';
  }
}

function renderForm(props) {
  const form = get('SELECT * FROM forms WHERE id=?', props.formId || 1);
  if (!form) return '';
  let fields = [];
  try { fields = JSON.parse(form.fields || '[]'); } catch (_) { fields = []; }
  const inputs = fields
    .map((f) => {
      const req = f.required ? 'required' : '';
      const label = `<label>${esc(f.label)}${f.required ? ' *' : ''}</label>`;
      if (f.type === 'textarea') {
        return `<div class="field field-full">${label}<textarea name="${esc(f.key)}" rows="4" placeholder="${esc(f.placeholder || '')}" ${req}></textarea></div>`;
      }
      if (f.type === 'select') {
        return `<div class="field">${label}<select name="${esc(f.key)}" ${req}>${(f.options || []).map((o) => `<option>${esc(o)}</option>`).join('')}</select></div>`;
      }
      const type = f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : 'text';
      return `<div class="field">${label}<input type="${type}" name="${esc(f.key)}" placeholder="${esc(f.placeholder || '')}" ${req}></div>`;
    })
    .join('');
  return `<div class="form-wrap" id="form-${form.id}">
    ${props.title ? `<h2 class="section-title">${esc(props.title)}</h2>` : ''}
    ${props.desc ? `<p class="section-sub">${esc(props.desc)}</p>` : ''}
    <form class="lead-form" data-form-id="${form.id}">
      <div class="form-grid">${inputs}</div>
      <button class="btn btn-primary" type="submit">${esc(form.submit_text || 'Send')}</button>
      <p class="form-msg" data-role="msg"></p>
    </form>
  </div>`;
}

function renderModal() {
  const rows = all("SELECT * FROM components WHERE visible=1 AND type='modal' ORDER BY sort_order, id");
  if (!rows.length) return '';
  return rows
    .map((r) => {
      let cfg = {};
      try { cfg = JSON.parse(r.config || '{}'); } catch (_) { cfg = {}; }
      const delay = Number(cfg.delay || 0) * 1000;
      return `<div class="modal" data-modal data-delay="${delay}" hidden>
        <div class="modal-mask" data-close></div>
        <div class="modal-card">
          <button class="modal-x" data-close aria-label="Close">×</button>
          ${cfg.image ? `<div class="modal-media"><img src="${url(cfg.image, '')}" alt=""></div>` : ''}
          <div class="modal-body">
            <h3>${esc(cfg.title)}</h3>
            <div class="prose">${safeHtml(cfg.html)}</div>
            ${cfg.buttonLabel ? `<a class="btn btn-primary" href="${url(cfg.buttonUrl)}">${esc(cfg.buttonLabel)}</a>` : ''}
          </div>
        </div>
      </div>`;
    })
    .join('');
}

function renderFloating() {
  const rows = all("SELECT * FROM components WHERE visible=1 AND type='floating' ORDER BY sort_order, id");
  return rows
    .map((r) => {
      let cfg = {};
      try { cfg = JSON.parse(r.config || '{}'); } catch (_) { cfg = {}; }
      const target = cfg.target === '_blank' ? '_blank' : '_self';
      return `<a class="floating-cta" href="${url(cfg.url)}" target="${target}"${target === '_blank' ? ' rel="noopener noreferrer"' : ''}>${esc(cfg.label || 'Talk to us')}</a>`;
    })
    .join('');
}

function renderPage(page, settings, opts = {}) {
  const blocks = opts.draft ? JSON.parse(page.blocks || '[]') : JSON.parse(page.published_blocks || page.blocks || '[]');
  const content = blocks.map(renderBlock).join('') + renderModal();
  const bodyClass = page.is_home ? 'page-home' : 'page-inner';
  return layout({
    title: page.seo_title && page.seo_title !== page.title ? page.seo_title : page.title,
    description: page.seo_desc || page.summary || settings.seo_description,
    keywords: page.seo_keywords || settings.seo_keywords,
    canonical: `${settings.domain || ''}/p/${page.slug}`.replace(/\/p\/home$/, '/'),
    settings,
    content,
    bodyClass,
    pageSlug: page.slug
  });
}

function renderHome(settings) {
  const page = get('SELECT * FROM pages WHERE is_home=1 LIMIT 1') || get("SELECT * FROM pages WHERE slug='home' LIMIT 1");
  if (!page) return null;
  return renderPage(page, settings);
}

function renderColumn(slug, settings) {
  const col = get('SELECT * FROM columns WHERE slug=? AND visible=1', slug);
  if (!col) return null;
  const rows = all("SELECT * FROM pages WHERE column_id=? AND status='published' ORDER BY created_at DESC", col.id);
  const cards = rows
    .map(
      (r) => `<a class="news-row reveal${r.cover_url ? ' has-thumb' : ''}" href="/p/${esc(r.slug)}">
        ${r.cover_url ? `<span class="news-thumb"><img src="${url(r.cover_url)}" alt="${esc(r.title)}" loading="lazy"></span>` : ''}
        <div class="news-date">${fmtDate(r.published_at || r.created_at)}</div>
        <div class="news-main"><h3>${esc(r.title)}</h3><p>${esc(r.summary)}</p></div>
        <span class="news-arrow">→</span>
      </a>`
    )
    .join('');
  const content = `<section class="page-hero"><div class="container">
      <h1>${esc(col.name)}</h1>
      <p>${esc(col.seo_desc || '')}</p>
    </div></section>
    <section class="section"><div class="container"><div class="news-list">${cards || '<p class="empty">Nothing here yet.</p>'}</div></div></section>` + renderModal();
  return layout({ title: col.name, description: col.seo_desc, settings, content, bodyClass: 'page-inner', pageSlug: col.slug });
}

function render404(settings) {
  const content = `<section class="page-hero error-hero"><div class="container">
      <h1>404</h1><p>This page doesn't exist — it may have moved or been taken offline.</p>
      <a class="btn btn-primary" href="/">Back to home</a>
    </div></section>`;
  return layout({ title: 'Page not found', settings, content, bodyClass: 'page-inner' });
}

/* =====================================================================
   会员前台：登录 / 我的 / 客服 / 直播间
   只做站内权益与信息展示，没有任何充值、提现、转账入口。
   ===================================================================== */

function frameUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

// 首页四宫格图标：后台在“图标”里填 user / book / chat / live 即可，也兼容旧的 emoji 或图片地址
const ENTRY_ICON = {
  user: svg('<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.5c.6-3.6 3.6-5.6 7.2-5.6s6.6 2 7.2 5.6"/>'),
  book: svg('<path d="M12 6.6C10.2 5 7.6 4.4 4.4 4.6v13.2c3.2-.2 5.8.4 7.6 2 1.8-1.6 4.4-2.2 7.6-2V4.6c-3.2-.2-5.8.4-7.6 2Z"/><path d="M12 6.6v13.2"/>'),
  chat: svg('<path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H8.6L4 21.5v-4.7A7.5 7.5 0 1 1 20.5 11.5Z"/>'),
  live: svg('<rect x="3" y="4.5" width="18" height="13" rx="2.5"/><path d="M8 21h8"/><path d="M10.5 8.6l4 2.4-4 2.4V8.6Z"/>')
};

const TAB_ITEMS = [
  { key: 'home', label: 'Home', href: '/', icon: svg('<path d="M3 10.6 12 3l9 7.6"/><path d="M5.5 9.4V21h13V9.4"/>') },
  { key: 'support', label: 'Support', href: '/support', icon: svg('<path d="M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H8.6L4 21.5v-4.7A7.5 7.5 0 1 1 20.5 11.5Z"/><path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01"/>') },
  { key: 'live', label: 'Live', href: '/live', icon: svg('<rect x="3" y="4.5" width="18" height="13" rx="2.5"/><path d="M8 21h8"/><path d="M10.5 8.6l4 2.4-4 2.4V8.6Z"/>') },
  { key: 'account', label: 'Me', href: '/account', icon: svg('<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.5c.6-3.6 3.6-5.6 7.2-5.6s6.6 2 7.2 5.6"/>') }
];

function renderDownloadBanner(settings) {
  if (String(settings.download_banner_enabled ?? '1') !== '1') return '';
  const windowsUrl = /^\/uploads\/package-[a-z0-9]+-[a-f0-9]{12}\.(?:exe|msi)$/i.test(String(settings.download_windows_url || ''))
    ? settings.download_windows_url : '';
  const androidUrl = /^\/uploads\/package-[a-z0-9]+-[a-f0-9]{12}\.apk$/i.test(String(settings.download_android_url || ''))
    ? settings.download_android_url : '';
  if (!windowsUrl && !androidUrl) return '';
  return `<aside class="download-banner" aria-label="Software downloads">
    <div class="download-banner-copy"><strong>${esc(settings.download_banner_title || 'Download Browser Privacy Lab')}</strong><span>Choose the installer for your device.</span></div>
    <div class="download-banner-actions">
      ${windowsUrl ? `<a class="download-banner-button" href="${esc(windowsUrl)}" download>Windows download</a>` : ''}
      ${androidUrl ? `<a class="download-banner-button" href="${esc(androidUrl)}" download>Android download</a>` : ''}
    </div>
  </aside>`;
}

function appLayout({ title, settings, member, content, active, bodyClass }) {
  const tabs = TAB_ITEMS.map(
    (t) => `<a class="tabbar-item${active === t.key ? ' is-active' : ''}" href="${t.href}">
      <span class="tabbar-icon">${t.icon}</span><span>${esc(t.label)}</span></a>`
  ).join('');
  const right = member
    ? `<a class="app-user" href="/account"><span class="app-avatar">${esc((member.nickname || member.username).slice(0, 1))}</span><span class="app-user-name">${esc(member.nickname || member.username)}</span></a>`
    : bodyClass === 'page-auth'
      ? '<a class="btn btn-ghost btn-sm" href="/">Back to home</a>'
      : `<a class="btn btn-ghost btn-sm" href="/member/login">Log in / Sign up</a>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title ? `${title} · ${settings.site_name}` : settings.site_name)}</title>
<meta name="description" content="${esc(settings.seo_description || '')}">
<meta name="theme-color" content="${esc(settings.theme_color || '#1a56ff')}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="/member.css">
<style>:root{--brand:${esc(settings.theme_color || '#1a56ff')};--brand-dark:${esc(darken(settings.theme_color || '#1a56ff'))}}</style>
</head>
<body class="app-body ${esc(bodyClass || '')}">
<header class="app-header">
  <div class="app-header-inner">
    <a class="app-logo" href="/">
      ${settings.logo_url ? `<img src="${url(settings.logo_url, '')}" alt="${esc(settings.site_name)}">` : `<span class="logo-mark">${esc((settings.logo_text || settings.site_name || 'M').slice(0, 1))}</span>`}
      <b>${esc(settings.site_name)}</b>
    </a>
    ${right}
  </div>
</header>
${renderDownloadBanner(settings)}
${renderNewsTicker()}
<main class="app-main">${content}</main>
<nav class="tabbar">${tabs}</nav>
${renderFloating()}
<script src="/analytics.js" defer></script>
<script src="/news-ticker.js" defer></script>
<script src="/member.js" defer></script>
</body>
</html>`;
}

function renderMemberAuth(settings, mode) {
  const isLogin = mode !== 'register';
  const registerOpen = String(settings.member_register_open ?? '1') === '1';
  const content = `<div class="auth-wrap">
    <div class="auth-card">
      <h1>${isLogin ? 'Member log in' : 'Create account'}</h1>
      <p class="auth-sub">${isLogin ? 'Log in to see your credits and invitations.' : registerOpen ? `Get ${esc(settings.member_welcome_points || '0')} ${esc(settings.points_label || 'Credits')}` : 'Sign-ups are closed right now. Contact us for an account.'}</p>
      ${isLogin
        ? `<form id="memberLoginForm" class="auth-form" autocomplete="on">
            <label>Username<input name="username" type="text" placeholder="4-20 letters, numbers or underscores" required autocomplete="username"></label>
            <label>Password<input name="password" type="password" placeholder="Enter your password" required autocomplete="current-password"></label>
            <p class="auth-msg" data-msg></p>
            <button class="btn btn-primary btn-block" type="submit">Log in</button>
          </form>
          ${registerOpen ? '<p class="auth-alt">New here? <a href="/member/register">Create an account</a></p>' : ''}`
        : registerOpen
          ? `<form id="memberRegisterForm" class="auth-form">
              <label>Username<input name="username" type="text" placeholder="4-20 letters, numbers or underscores" required></label>
              <label>Nickname (optional)<input name="nickname" type="text" placeholder="Shown to others" maxlength="24"></label>
              <label>Password<input name="password" type="password" placeholder="At least 8 characters" required minlength="8"></label>
              <label>Confirm password<input name="password2" type="password" placeholder="Type it again" required minlength="8"></label>
              <label>Invitation code<input name="inviteCode" type="text" placeholder="Enter your admin-issued code" required autocomplete="off"></label>
              <div class="captcha-row">
                <div class="captcha-prompt" data-captcha-prompt aria-live="polite">Loading verification…</div>
                <button class="btn btn-ghost btn-sm" type="button" data-captcha-refresh>Refresh</button>
              </div>
              <input name="captchaToken" type="hidden">
              <label>Verification answer<input name="captchaAnswer" type="text" inputmode="numeric" placeholder="Enter the answer" required autocomplete="off"></label>
              <p class="auth-msg" data-msg></p>
              <button class="btn btn-primary btn-block" type="submit" disabled>Sign up and log in</button>
            </form>
            <p class="auth-alt">Already a member? <a href="/member/login">Log in</a></p>`
          : '<p class="auth-alt">Sign-ups are closed. <a href="/">Back to home</a></p>'}
      ${settings.member_notice ? `<p class="auth-note">${esc(settings.member_notice)}</p>` : ''}
    </div>
  </div>`;
  return appLayout({ title: isLogin ? 'Member log in' : 'Create account', settings, member: null, content, active: '', bodyClass: 'page-auth' });
}

function renderAccount(member, settings) {
  const M = require('./member');
  const points = M.listPoints(member.id, 50);
  const actions = M.listActions(member.id, 50);
  const activationRequests = M.listActivationRequests(member.id, 50);
  const rewardTiers = M.getActivationRewardTiers();
  const binding = get('SELECT status,review_note FROM member_binding_requests WHERE member_id=? ORDER BY id DESC LIMIT 1', member.id);
  const parsedFields = JSON.parse(settings.member_binding_fields || '[]');
  if (!Array.isArray(parsedFields)) throw new Error('Invalid member binding form configuration');
  const bindingFields = parsedFields.filter((field) =>
    field && /^[a-z][a-z0-9_]{0,39}$/.test(String(field.key || '')) &&
    String(field.label || '').length > 0 &&
    ['text', 'email', 'tel', 'textarea', 'select'].includes(field.type)
  );
  const bindingFieldsHtml = bindingFields.map((field) => {
    const required = field.required ? ' required' : '';
    const options = field.type === 'select'
      ? `<option value="">Choose an option</option>${(Array.isArray(field.options) ? field.options : []).map((option) => `<option value="${esc(option)}">${esc(option)}</option>`).join('')}`
      : '';
    const control = field.type === 'textarea'
      ? `<textarea name="${esc(field.key)}" data-binding-field maxlength="1000"${required}></textarea>`
      : field.type === 'select'
        ? `<select name="${esc(field.key)}" data-binding-field${required}>${options}</select>`
        : `<input name="${esc(field.key)}" type="${esc(field.type)}" data-binding-field maxlength="200"${required}>`;
    return `<label>${esc(field.label)}${field.required ? ' *' : ''}${control}</label>`;
  }).join('');
  const bindingControls = binding && binding.status === 'approved'
    ? '<div class="profile-binding"><span class="binding-status is-approved" data-binding-status>Binding approved</span></div>'
    : binding && binding.status === 'pending'
      ? '<div class="profile-binding"><span class="binding-status" data-binding-status>Application pending</span></div>'
      : binding && binding.status === 'rejected'
        ? `<div class="profile-binding"><span class="binding-status is-rejected" data-binding-status>Application rejected</span>${bindingFields.length ? '<button class="btn btn-binding" type="button" data-open-binding>Submit again</button>' : ''}</div>`
        : bindingFields.length
          ? '<div class="profile-binding"><button class="btn btn-binding" type="button" data-open-binding>Bind account</button></div>'
          : '';
  const label = settings.points_label || 'Credits';
  const code = M.memberCode(member.id);
  const activationStatus = { pending: 'Pending this round', approved: 'Returned automatically', rejected: 'Rejected' };
  const activationImages = {
    '车费广告商': '/assets/activation-transport-brands.svg',
    '酒店广告商': '/assets/activation-hotel-brands.svg',
    '安全验证': '/assets/activation-security.svg',
    '会员激活': '/assets/activation-member-card.png'
  };
  const activationImageAlt = {
    '车费广告商': 'SIXT, Hertz, Enterprise, Avis',
    '酒店广告商': 'Marriott International, Hilton, Hyatt, IHG',
    '安全验证': '',
    '会员激活': 'Membership activation'
  };
  const activationLabels = {
    '车费广告商': 'Vehicle advertiser',
    '酒店广告商': 'Hotel advertiser',
    '安全验证': 'Security verification',
    '会员激活': 'Membership activation'
  };
  const activationRatingLabels = { '一般': 'Average', '很棒': 'Great', '完美': 'Perfect', '其他': 'Other' };
  const rewardTierText = rewardTiers.map((tier, index) => {
    const low = index === 0 ? 1 : Number(rewardTiers[index - 1].maxPoints) + 1;
    const range = tier.maxPoints === null ? `${low}+` : `${low}-${tier.maxPoints}`;
    return `${range}: ${tier.minPercent}-${tier.maxPercent}% extra`;
  }).join(' · ');
  const activationCategoryCodes = Object.fromEntries(
    Object.entries(M.ACTIVATION_CATEGORY_CODES).map(([code, category]) => [category, code])
  );
  const pointRows = points.length
    ? points.map((r) => `<tr>
        <td class="pl-time">${esc(String(r.created_at).slice(5, 16).replace('T', ' '))}</td>
        <td class="pl-delta ${r.delta > 0 ? 'is-plus' : 'is-minus'}">${r.delta > 0 ? '+' : ''}${r.delta}</td>
        <td class="pl-balance">${r.balance_after}</td>
        <td class="pl-note">${esc(r.note || '')}<span class="pl-op">${esc(r.operator || '')}</span></td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="pl-empty">No records yet</td></tr>';
  const actionRows = actions.length
    ? actions.map((r) => `<tr><td class="pl-time">${esc(String(r.created_at).slice(5, 16).replace('T', ' '))}</td><td>${esc(r.action)}</td><td class="pl-note">${esc(r.detail || '')}</td></tr>`).join('')
    : '<tr><td colspan="3" class="pl-empty">No activity yet</td></tr>';
  const activationRows = activationRequests.length
    ? activationRequests.map((r) => `<tr>
        <td class="pl-time">${esc(String(r.created_at).slice(5, 16).replace('T', ' '))}</td>
        <td>${esc(activationLabels[r.category] || r.category)}</td>
        <td>${esc((r.ratings || []).map((rating) => activationRatingLabels[rating] || rating).join(', '))}</td>
        <td>${r.unit_points ? `${r.unit_points} × ${r.ratings.length} = ${r.points}` : r.points}</td>
        <td>${r.bonus_percent || 0}% · +${Number(r.bonus_points || 0)}</td>
        <td>${r.cycle_id === null ? (r.status === 'approved' ? r.reward_points : '—') : `${r.status === 'pending' ? 'Expected' : 'Returned'} ${r.reward_points}`}</td>
        <td>${esc(r.cycle_id === null ? (r.status === 'pending' ? 'Pending review' : r.status === 'approved' ? 'Approved' : activationStatus[r.status] || r.status) : activationStatus[r.status] || r.status)}</td>
        <td class="pl-note">${esc(r.review_note || r.detail || '')}</td>
      </tr>`).join('')
    : '<tr><td colspan="8" class="pl-empty">No activation history yet</td></tr>';
  const activationCategories = M.ACTIVATION_CATEGORIES.map((category) =>
    `<button class="activation-category" type="button" data-activation-category="${esc(activationCategoryCodes[category])}" data-activation-label="${esc(activationLabels[category] || category)}">
      <img src="${activationImages[category]}" alt="${esc(activationImageAlt[category])}" loading="lazy"><span>${esc(activationLabels[category] || category)}</span>
    </button>`
  ).join('');
  const activationRatings = M.ACTIVATION_RATINGS.map((rating) =>
    `<button class="activation-rating" type="button" data-activation-rating="${esc(Object.keys(M.ACTIVATION_RATING_CODES).find((code) => M.ACTIVATION_RATING_CODES[code] === rating))}" aria-pressed="false">${esc(activationRatingLabels[rating] || rating)}</button>`
  ).join('');

  const content = `<div class="account-wrap">
    <section class="profile-card">
      <div class="profile-avatar">${esc((member.nickname || member.username).slice(0, 1))}</div>
      <div class="profile-meta">
        <h1>${esc(member.nickname || member.username)}</h1>
        <p class="profile-sub">ID: ${esc(code)} · Lv.${esc(member.level)}</p>
        <p class="profile-points"><b>${member.points}</b><span>${esc(label)}</span></p>
      </div>
      ${bindingControls}
    </section>
    ${binding && binding.status === 'rejected' && binding.review_note ? `<p class="binding-review-note">Review note: ${esc(binding.review_note)}</p>` : ''}
    ${bindingFields.length && (!binding || binding.status === 'rejected') ? `<dialog class="binding-dialog" id="bindingDialog">
      <form id="memberBindingForm">
        <h2>Submit binding details</h2>
        <p class="binding-dialog-note">Your information will be sent to the administrators for review. Do not enter passwords, access tokens, or other account secrets.</p>
        <div class="binding-fields">${bindingFieldsHtml}</div>
        <p class="auth-msg" data-msg aria-live="polite"></p>
        <div class="binding-dialog-actions">
          <button class="btn btn-ghost" type="button" data-close-binding>Cancel</button>
          <button class="btn btn-primary" type="submit">Submit for review</button>
        </div>
      </form>
    </dialog>` : ''}

    ${settings.member_notice ? `<p class="account-notice" data-notice>${esc(settings.member_notice)}</p>` : ''}

    <div class="account-tabs">
      <button class="account-tab is-active" data-tab="points">${esc(label)} history</button>
      <button class="account-tab" data-tab="activation">Activation</button>
      <button class="account-tab" data-tab="actions">Activity</button>
      <button class="account-tab" data-tab="settings">Settings</button>
    </div>

    <section class="account-panel is-active" data-panel="points">
      <div class="panel-title">${points.length} record${points.length === 1 ? '' : 's'} · latest 50 shown</div>
      <div class="table-wrap"><table class="mini-table">
        <thead><tr><th>Date</th><th>Change</th><th>Balance</th><th>Note</th></tr></thead>
        <tbody>${pointRows}</tbody>
      </table></div>
    </section>

    <section class="account-panel" data-panel="activation">
      <p class="activation-intro">TimeID: <strong data-time-id>--</strong> · Next cycle in <span data-time-remaining>--:--</span></p>
      <div class="activation-grid">${activationCategories}</div>
      <form id="activationGiftForm" class="activation-form" data-reward-tiers="${esc(JSON.stringify(rewardTiers))}" hidden>
        <h3 data-activation-title></h3>
        <input type="hidden" name="category">
        <fieldset class="activation-ratings">
          <legend>Select ratings (choose all that apply)</legend>
          <div class="activation-rating-grid">${activationRatings}</div>
        </fieldset>
        <label class="activation-other" data-activation-other hidden>
          Other details
          <input name="detail" type="text" maxlength="200" placeholder="Enter details">
        </label>
        <label class="activation-points">
          Credits per rating
          <input name="points" type="number" min="1" max="1000000" step="1" required inputmode="numeric" placeholder="1 - 1,000,000">
        </label>
        <p class="activation-total" data-gift-total aria-live="polite">Total debit: 0 credits</p>
        <p class="activation-reward-rules">${esc(rewardTierText)}. The principal is returned with an additional random bonus after the TimeID closes.</p>
        <p class="activation-reward-estimate" data-reward-estimate aria-live="polite"></p>
        <p class="auth-msg" data-msg aria-live="polite"></p>
        <button class="btn btn-primary" type="submit">Submit</button>
      </form>
      <div class="activation-history">
        <h3>Activation history</h3>
        <div class="table-wrap"><table class="mini-table">
          <thead><tr><th>Date</th><th>Category</th><th>Ratings</th><th>Credits debited</th><th>Bonus</th><th>Total returned</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>${activationRows}</tbody>
        </table></div>
      </div>
    </section>

    <section class="account-panel" data-panel="actions">
      <div class="panel-title">Account activity</div>
      <div class="table-wrap"><table class="mini-table">
        <thead><tr><th>Date</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>${actionRows}</tbody>
      </table></div>
    </section>

    <section class="account-panel" data-panel="settings">
      <form id="profileForm" class="set-form">
        <label>Nickname<input name="nickname" type="text" maxlength="24" value="${esc(member.nickname || '')}"></label>
        <label>Username<input type="text" value="${esc(member.username)}" disabled></label>
        <button class="btn btn-primary btn-sm" type="submit">Save nickname</button>
      </form>
      <form id="pwdForm" class="set-form">
        <label>Current password<input name="oldPassword" type="password" required autocomplete="current-password"></label>
        <label>New password<input name="newPassword" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Confirm new password<input name="newPassword2" type="password" required minlength="8" autocomplete="new-password"></label>
        <button class="btn btn-primary btn-sm" type="submit">Change password</button>
      </form>
      <button class="btn btn-ghost btn-sm" id="memberLogout" type="button">Log out</button>
    </section>
  </div>`;
  return appLayout({ title: 'Me', settings, member, content, active: 'account', bodyClass: 'page-account' });
}

function renderEmbedPage({ title, url: target, settings, member, active, hint }) {
  const src = frameUrl(target);
  const content = src
    ? `<div class="embed-wrap"><iframe class="embed-frame" src="${esc(src)}" title="${esc(title)}" allow="camera; microphone; fullscreen; autoplay; encrypted-media" referrerpolicy="no-referrer"></iframe></div>`
    : `<div class="embed-empty"><div class="embed-empty-card">
        <h2>${esc(title)} isn't set up yet</h2>
        <p>${esc(hint)}</p>
        <p class="small muted">Admin → Settings → ${esc(title)} URL. Paste an https link, then reload this page.</p>
        <a class="btn btn-primary btn-sm" href="/">Back to home</a>
      </div></div>`;
  return appLayout({ title, settings, member, content, active, bodyClass: 'page-embed' });
}

function renderSupport(settings, member) {
  return renderEmbedPage({
    title: 'Support',
    url: settings.support_url,
    settings,
    member,
    active: 'support',
    hint: 'Paste the URL of any hosted chat page — Intercom, Crisp, Tawk.to or a WhatsApp Business web link — and it shows up here.'
  });
}

function renderLive(settings, member) {
  return renderEmbedPage({
    title: 'Live',
    url: settings.live_url,
    settings,
    member,
    active: 'live',
    hint: 'Any embeddable live page works (H5 player, platform share page). Some platforms block iframes — use their embed code instead.'
  });
}

module.exports = {
  esc,
  safeHtml,
  url,
  layout,
  renderPage,
  renderHome,
  renderColumn,
  render404,
  renderBlock,
  buildNav,
  renderMemberAuth,
  renderAccount,
  renderSupport,
  renderLive
};
