const { chromium } = require('playwright');

const API_URL = process.env.API_URL || 'http://localhost:3005';
const API_KEY = process.env.API_KEY || 'backlink-dashboard-key-2024';
const SITEMAP_SITES = (process.env.SITES_SITEMAP || 'zighomes.com,showtickit.com').split(',').map(s => s.trim());

const headers = {
  'Content-Type': 'application/json',
  'x-api-key': API_KEY
};

async function api(path, options = {}) {
  const url = `${API_URL}${path}`;
  const res = await fetch(url, {
    headers,
    ...options
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json();
}

async function fetchSitemapUrls(domain) {
  const urls = [];
  const sitemapUrl = `https://${domain}/sitemap.xml`;

  console.log(`  Fetching ${sitemapUrl}...`);
  let res;
  try {
    res = await fetch(sitemapUrl, { timeout: 15000 });
  } catch {
    console.log(`  Failed to fetch sitemap.xml, trying sitemap_index.xml...`);
    try {
      res = await fetch(`https://${domain}/sitemap_index.xml`, { timeout: 15000 });
    } catch {
      console.log(`  Could not fetch any sitemap for ${domain}`);
      return urls;
    }
  }

  if (!res.ok) {
    console.log(`  HTTP ${res.status} for ${domain}`);
    return urls;
  }

  const xml = await res.text();

  const locMatches = xml.match(/<loc>([^<]+)<\/loc>/g);
  if (!locMatches) {
    console.log(`  No <loc> entries found in sitemap`);
    return urls;
  }

  const allLocs = locMatches.map(m => m.replace(/<\/?loc>/g, '').trim());

  if (allLocs.length === 0) return urls;

  const firstLoc = allLocs[0];

  if (firstLoc.endsWith('.xml') || firstLoc.includes('sitemap') || firstLoc.includes('post-sitemap')) {
    console.log(`  Detected sitemap index with ${allLocs.length} sub-sitemaps, fetching...`);
    for (const sub of allLocs.slice(0, 20)) {
      try {
        const subRes = await fetch(sub, { timeout: 10000 });
        if (subRes.ok) {
          const subXml = await subRes.text();
          const subLocs = subXml.match(/<loc>([^<]+)<\/loc>/g);
          if (subLocs) {
            for (const sl of subLocs) {
              const clean = sl.replace(/<\/?loc>/g, '').trim();
              if (!clean.endsWith('.xml') && !clean.includes('sitemap')) {
                urls.push(clean);
              }
            }
          }
        }
      } catch {
        // skip failed sub-sitemaps
      }
    }
  } else {
    urls.push(...allLocs);
  }

  console.log(`  Found ${urls.length} URLs from ${domain} sitemap`);
  return urls;
}

function urlToTitle(url) {
  try {
    const path = new URL(url).pathname;
    const parts = path.replace(/\/$/, '').split('/').filter(Boolean);
    const last = parts.pop() || url;
    return last
      .replace(/\.(html?|php|aspx?)$/i, '')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase())
      .trim() || url;
  } catch {
    return url;
  }
}

async function scanSitemaps() {
  console.log('\n=== SITEMAP SCAN ===');
  let allNewUrls = [];

  for (const domain of SITEMAP_SITES) {
    console.log(`\nScanning ${domain}...`);
    const urls = await fetchSitemapUrls(domain);
    const entries = [...new Set(urls)].map(url => ({
      url,
      title: urlToTitle(url),
      category: 'link',
      notes: `From ${domain} sitemap`
    }));
    allNewUrls.push(...entries);
  }

  if (allNewUrls.length === 0) {
    console.log('No URLs found from any sitemap');
    return [];
  }

  console.log(`\n${allNewUrls.length} total URLs found, sending to API...`);

  const CHUNK = 50;
  let totalInserted = 0;

  for (let i = 0; i < allNewUrls.length; i += CHUNK) {
    const chunk = allNewUrls.slice(i, i + CHUNK);
    try {
      const result = await api('/api/links/bulk', {
        method: 'POST',
        body: JSON.stringify({ links: chunk, source: 'sitemap' })
      });
      totalInserted += result.inserted || 0;
      console.log(`  Chunk ${i / CHUNK + 1}: inserted ${result.inserted}, skipped ${result.skipped}`);
    } catch (err) {
      console.error(`  Chunk ${i / CHUNK + 1} failed: ${err.message}`);
    }
  }

  console.log(`\nTotal new links added: ${totalInserted}`);
  return allNewUrls;
}

async function submitToSites() {
  console.log('\n=== AUTO SUBMIT ===');

  console.log('Ensuring daily submissions exist...');
  try {
    const result = await api('/api/submissions/create-daily', {
      method: 'POST',
      body: JSON.stringify({})
    });
    console.log(`  Created ${result.created} pending submissions`);
  } catch (err) {
    console.error(`  Failed to create daily submissions: ${err.message}`);
  }

  console.log('Fetching pending submissions...');
  let pending;
  try {
    pending = await api('/api/submissions/pending');
  } catch (err) {
    console.error(`  Failed to fetch pending: ${err.message}`);
    return;
  }

  if (!pending || pending.length === 0) {
    console.log('  No pending submissions to process');
    return;
  }

  console.log(`  ${pending.length} pending submissions found`);

  const browser = await chromium.launch({ headless: true });

  for (const sub of pending) {
    const link = sub.links || {};
    const site = sub.backlink_sites || {};
    const siteSubmitUrl = site.submit_url || '';
    const linkUrl = link.url || '';
    const linkTitle = link.title || '';

    console.log(`\n  Submitting: "${linkTitle}" -> ${site.name || siteSubmitUrl}`);

    try {
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      });
      const page = await context.newPage();

      await page.goto(siteSubmitUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2000);

      const filled = await fillForm(page, linkUrl, linkTitle);

      if (filled) {
        await page.waitForTimeout(1000);

        const submitBtn = await page.$('button[type="submit"], input[type="submit"], button:has-text("Submit"), button:has-text("submit")');
        if (submitBtn) {
          await submitBtn.click();
          await page.waitForTimeout(3000);
        } else {
          await page.evaluate(() => {
            const forms = document.querySelectorAll('form');
            for (const form of forms) {
              form.dispatchEvent(new Event('submit'));
              break;
            }
          });
          await page.waitForTimeout(2000);
        }

        await api(`/api/submissions/${sub.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'submitted' })
        });
        console.log(`  ✓ Submitted successfully`);
      } else {
        await api(`/api/submissions/${sub.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'failed', error_msg: 'Could not find form fields' })
        });
        console.log(`  ✗ Failed: could not find form fields`);
      }

      await context.close();
    } catch (err) {
      console.error(`  ✗ Error: ${err.message}`);
      try {
        await api(`/api/submissions/${sub.id}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'error', error_msg: err.message.slice(0, 500) })
        });
      } catch {}
    }
  }

  await browser.close();
  console.log('\n=== Auto-submit complete ===');
}

async function fillForm(page, url, title) {
  const fields = [
    { label: 'url', selectors: ['input[name="url"]', 'input[name="website"]', 'input[name="site"]', 'input[type="url"]', 'input[placeholder*="url" i]', 'input[placeholder*="website" i]', 'input[placeholder*="link" i]', 'input[id*="url" i]'] },
    { label: 'title', selectors: ['input[name="title"]', 'input[name="name"]', 'input[name="headline"]', 'input[placeholder*="title" i]', 'input[placeholder*="name" i]', 'input[id*="title" i]'] },
    { label: 'description', selectors: ['textarea', 'textarea[name="description"]', 'textarea[name="desc"]', 'textarea[placeholder*="description" i]', 'textarea[id*="description" i]'] },
    { label: 'email', selectors: ['input[name="email"]', 'input[type="email"]', 'input[placeholder*="email" i]'] }
  ];

  let filled = 0;

  for (const field of fields) {
    for (const selector of field.selectors) {
      const els = await page.$$(selector);
      for (const el of els) {
        const isHidden = await el.evaluate(el => el.offsetParent === null || el.type === 'hidden');
        if (isHidden) continue;

        let value;
        if (field.label === 'url') value = url;
        else if (field.label === 'title') value = title;
        else if (field.label === 'description') value = `Check out: ${title} - ${url}`;
        else if (field.label === 'email') value = '';

        if (value) {
          await el.fill(value);
          filled++;
        }
        break;
      }
      if (filled > 0 && field.label === 'url') break;
    }
  }

  return filled > 0;
}

async function main() {
  console.log('=== Backlink Automator ===');
  console.log(`API: ${API_URL}`);
  console.log(`Sitemap sites: ${SITEMAP_SITES.join(', ')}`);
  console.log(new Date().toISOString());

  try {
    await scanSitemaps();
  } catch (err) {
    console.error(`Sitemap scan error: ${err.message}`);
  }

  try {
    await submitToSites();
  } catch (err) {
    console.error(`Auto-submit error: ${err.message}`);
  }

  console.log('\n=== Done ===');
}

if (require.main === module) {
  main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { main, scanSitemaps, submitToSites };
