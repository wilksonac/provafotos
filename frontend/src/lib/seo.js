/**
 * SEO técnico, Open Graph, Twitter Cards, JSON-LD LocalBusiness/ProfessionalService
 * e injeção condicional de tags de medição (GA4, GTM, Meta Pixel, Search Console).
 */
import { DEFAULT_SEO_CONFIG, SITE_DOMAIN } from './siteConfig';

function upsertMeta(attrName, attrValue, content) {
  if (typeof document === 'undefined') return;
  const selector = `meta[${attrName}="${attrValue}"]`;
  let el = document.head.querySelector(selector);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel, href) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!href) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/**
 * Atualiza meta tags, canonical, OG/Twitter e JSON-LD conforme a rota atual.
 */
export function applySeoMetadata({
  title,
  description,
  path = '/',
  ogImage = '',
  ogType = 'website',
  noindex = false,
  contato = {}
} = {}) {
  if (typeof document === 'undefined') return;

  const finalTitle = String(title || contato?.seo_title || DEFAULT_SEO_CONFIG.site_title).trim();
  const finalDesc = String(description || contato?.seo_description || DEFAULT_SEO_CONFIG.meta_description).trim();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const canonicalUrl = `${SITE_DOMAIN}${cleanPath === '/' ? '/' : cleanPath}`;

  // Apenas URLs HTTP(S) válidas servem para og:image (data: URLs são ignoradas por crawlers)
  const rawImage = String(ogImage || contato?.seo_og_image || '').trim();
  const validOgImage = /^https?:\/\//i.test(rawImage) ? rawImage : '';

  document.title = finalTitle;
  upsertMeta('name', 'description', finalDesc);
  upsertMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
  upsertLink('canonical', canonicalUrl);

  // Open Graph
  upsertMeta('property', 'og:locale', 'pt_BR');
  upsertMeta('property', 'og:site_name', 'Wilkson Fotografias');
  upsertMeta('property', 'og:type', ogType);
  upsertMeta('property', 'og:title', finalTitle);
  upsertMeta('property', 'og:description', finalDesc);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', validOgImage);

  // Twitter Cards
  upsertMeta('name', 'twitter:card', validOgImage ? 'summary_large_image' : 'summary');
  upsertMeta('name', 'twitter:title', finalTitle);
  upsertMeta('name', 'twitter:description', finalDesc);
  upsertMeta('name', 'twitter:image', validOgImage);

  // JSON-LD LocalBusiness / ProfessionalService (omitindo campos vazios)
  const schema = {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', 'ProfessionalService'],
    name: 'Wilkson Fotografias',
    url: SITE_DOMAIN
  };

  if (finalDesc) schema.description = finalDesc;
  if (validOgImage) schema.image = validOgImage;

  const phone = String(contato?.telefone || '').trim();
  if (phone) schema.telephone = phone;

  const email = String(contato?.email || '').trim();
  if (email) schema.email = email;

  const city = String(contato?.seo_cidade || '').trim();
  const state = String(contato?.seo_estado || '').trim();
  const addressStr = String(contato?.endereco || '').trim();
  if (city || state || addressStr) {
    const addr = { '@type': 'PostalAddress', addressCountry: 'BR' };
    if (city) addr.addressLocality = city;
    if (state) addr.addressRegion = state;
    if (!city && addressStr) addr.addressLocality = addressStr;
    schema.address = addr;
    if (city) {
      schema.areaServed = state ? `${city}/${state}` : city;
    }
  }

  const igRaw = String(contato?.instagram || '').trim();
  if (igRaw) {
    const igUrl = igRaw.startsWith('http')
      ? igRaw
      : `https://instagram.com/${igRaw.replace(/^@/, '')}`;
    schema.sameAs = [igUrl];
  }

  let ldEl = document.head.querySelector('script[data-wilkson-ld="localbusiness"]');
  if (!ldEl) {
    ldEl = document.createElement('script');
    ldEl.type = 'application/ld+json';
    ldEl.setAttribute('data-wilkson-ld', 'localbusiness');
    document.head.appendChild(ldEl);
  }
  ldEl.textContent = JSON.stringify(schema);
}

/**
 * Injeta tags de medição SOMENTE quando o ID correspondente estiver preenchido no painel.
 * Com campo vazio, nenhum script/tag externo é carregado.
 */
export function applyTrackingTags(contato = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  // 1. Google Search Console verification meta tag
  const gsc = String(contato?.gsc_verification || '').trim();
  upsertMeta('name', 'google-site-verification', gsc);

  // 2. Google Analytics 4 (GA4)
  const ga4Id = String(contato?.ga4_id || '').trim();
  if (ga4Id && /^G-[A-Z0-9]+$/i.test(ga4Id)) {
    if (!document.head.querySelector(`script[data-wilkson-ga4="${ga4Id}"]`)) {
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
      s.setAttribute('data-wilkson-ga4', ga4Id);
      document.head.appendChild(s);

      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', ga4Id);
    }
  }

  // 3. Google Tag Manager (GTM)
  const gtmId = String(contato?.gtm_id || '').trim();
  if (gtmId && /^GTM-[A-Z0-9]+$/i.test(gtmId)) {
    if (!document.head.querySelector(`script[data-wilkson-gtm="${gtmId}"]`)) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
      s.setAttribute('data-wilkson-gtm', gtmId);
      document.head.appendChild(s);
    }
  }

  // 4. Meta Pixel
  const pixelId = String(contato?.meta_pixel_id || '').replace(/\D/g, '');
  if (pixelId && pixelId.length >= 8) {
    if (!document.head.querySelector(`script[data-wilkson-pixel="${pixelId}"]`)) {
      if (!window.fbq) {
        const fbq = function (...args) {
          if (fbq.callMethod) fbq.callMethod.apply(fbq, args);
          else fbq.queue.push(args);
        };
        fbq.push = fbq;
        fbq.loaded = true;
        fbq.version = '2.0';
        fbq.queue = [];
        window.fbq = fbq;
        window._fbq = fbq;
      }
      const s = document.createElement('script');
      s.async = true;
      s.src = 'https://connect.facebook.net/en_US/fbevents.js';
      s.setAttribute('data-wilkson-pixel', pixelId);
      document.head.appendChild(s);

      window.fbq('init', pixelId);
      window.fbq('track', 'PageView');
    }
  }
}
