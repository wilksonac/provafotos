/**
 * Vercel Serverless Function — /robots.txt
 */
module.exports = function handler(req, res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=86400');

  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /*?gallery=',
    'Disallow: /*?album=',
    'Disallow: /*?contrato=',
    '',
    'Sitemap: https://wilksonfotografias.com.br/sitemap.xml',
    ''
  ].join('\n');

  res.status(200).send(body);
};
