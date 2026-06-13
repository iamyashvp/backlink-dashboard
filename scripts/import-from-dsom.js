const { chromium } = require('playwright');

const API_URL = process.env.API_URL || 'http://localhost:3005';
const API_KEY = process.env.API_KEY || 'backlink-dashboard-key-2024';

async function api(method, path, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function extractDirectorySites() {
  console.log('Launching browser...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  console.log('Navigating to https://www.dsom.in/free-directory-submission-sites-lists ...');
  await page.goto('https://www.dsom.in/free-directory-submission-sites-lists', {
    waitUntil: 'networkidle',
    timeout: 60000
  });

  await page.waitForTimeout(3000);

  const links = await page.evaluate(() => {
    const seen = new Set();
    const results = [];

    const anchors = document.querySelectorAll('a[href]');
    for (const a of anchors) {
      const href = a.href.trim();
      try {
        const u = new URL(href);
        if (u.hostname === 'www.dsom.in' || u.hostname === 'dsom.in') continue;
        if (href.startsWith('javascript:')) continue;
        if (href.startsWith('#')) continue;
        if (href.startsWith('tel:')) continue;
        if (href.startsWith('mailto:')) continue;
        if (href.startsWith('whatsapp:')) continue;

        const domain = u.hostname.replace(/^www\./, '');
        if (seen.has(domain)) continue;
        seen.add(domain);

        const name = a.textContent.trim() || u.hostname;
        const submitUrl = href.endsWith('/') ? href + 'submit' : href + '/submit';

        results.push({
          name: name.slice(0, 200),
          url: href,
          submit_url: submitUrl,
          category: 'directory',
          notes: 'Imported from dsom.in free directory list'
        });
      } catch {
        // skip invalid URLs
      }
    }

    return results;
  });

  const textUrls = await page.evaluate(() => {
    const seen = new Set();
    const results = [];
    const text = document.body.innerText;

    const urlRegex = /(https?:\/\/)?(www\.)?[a-zA-Z0-9][-a-zA-Z0-9]*\.[a-zA-Z]{2,}(?:\/[^\s<>\"']*)?/g;
    let match;
    while ((match = urlRegex.exec(text)) !== null) {
      let url = match[0];
      if (!url.startsWith('http')) url = 'https://' + url;
      try {
        const u = new URL(url);
        let hostname = u.hostname.replace(/^www\./, '');
        hostname = hostname.split(':')[0];

        if (hostname === 'dsom.in' || hostname.endsWith('.dsom.in')) continue;
        if (hostname === 'facebook.com' || hostname === 'instagram.com' || hostname === 'youtube.com' || hostname === 'linkedin.com' || hostname === 'twitter.com' || hostname === 'x.com') continue;
        if (hostname.includes('google') || hostname.includes('whatsapp')) continue;
        if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname)) continue;
        if (hostname.split('.').length < 2) continue;

        const domain = hostname;
        if (seen.has(domain)) continue;
        seen.add(domain);

        const baseUrl = u.protocol + '//' + u.hostname;
        const submitUrl = baseUrl + '/submit';

        results.push({
          name: domain,
          url: baseUrl,
          submit_url: submitUrl,
          category: 'directory',
          notes: 'Imported from dsom.in free directory list'
        });
      } catch {
        // skip
      }
    }
    return results;
  });

  await browser.close();

  const allLinks = [...links, ...textUrls];
  const domainMap = new Map();
  for (const l of allLinks) {
    const domain = new URL(l.url).hostname.replace(/^www\./, '');
    if (!domainMap.has(domain)) domainMap.set(domain, l);
  }
  const uniqueLinks = [...domainMap.values()];

  console.log(`Found ${links.length} from <a> tags, ${textUrls.length} from text, ${uniqueLinks.length} unique total\n`);
  return uniqueLinks;
}

async function addToDatabase(sites) {
  const existing = await api('GET', '/api/sites');
  const existingDomains = new Set(
    existing.map(s => new URL(s.url).hostname.replace(/^www\./, ''))
  );

  const newSites = sites.filter(s => {
    const domain = new URL(s.url).hostname.replace(/^www\./, '');
    return !existingDomains.has(domain);
  });

  console.log(`Existing sites: ${existing.length}`);
  console.log(`New sites to add: ${newSites.length}`);
  console.log(`Skipped (duplicates): ${sites.length - newSites.length}\n`);

  let added = 0;
  let failed = 0;

  for (let i = 0; i < newSites.length; i++) {
    const site = newSites[i];
    try {
      await api('POST', '/api/sites', site);
      added++;
      process.stdout.write(`\r  [${i + 1}/${newSites.length}] Added: ${site.name.slice(0, 50)}`);
    } catch (err) {
      failed++;
      console.error(`\n  ✗ Failed to add ${site.url}: ${err.message}`);
    }

    if ((i + 1) % 20 === 0) {
      await new Promise(r => setTimeout(r, 500));
    }
  }

  console.log(`\n\nDone! Added ${added} sites, ${failed} failed`);
  return { added, failed };
}

async function main() {
  console.log('=== DSOM Directory Importer ===\n');

  const sites = await extractDirectorySites();

  if (sites.length === 0) {
    console.log('No sites found. Aborting.');
    return;
  }

  console.log('Sample entries:');
  sites.slice(0, 5).forEach(s => console.log(`  - ${s.name}: ${s.url}`));
  console.log();

  const result = await addToDatabase(sites);

  console.log(`\nTotal: ${result.added} imported, ${result.failed} errors`);
}

if (require.main === module) {
  main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
  });
}
