const { createClient } = require('@supabase/supabase-js');
const key = 'sb_publishable_MnkPy1_l06ZfK0xjUSFHiw_CyejMXmM';
const url = 'https://hsjzqzcycfzbciblbmow.supabase.co';
const sb = createClient(url, key);

async function main() {
  const garbled = ['directory.ldmstudio', 'supertools.therundown', 'websitesindex.medicalbillinglogic', 'dmoz.ebmdattorneys', 'seekwebsites.innovasysindia'];
  const { data: sites } = await sb.from('backlink_sites').select('id,url');
  let removed = 0;
  for (const s of sites) {
    if (garbled.some(g => s.url.includes(g))) {
      await sb.from('backlink_sites').delete().eq('id', s.id);
      removed++;
    }
  }
  console.log('Removed ' + removed + ' garbled sites');

  const { count: linkCount } = await sb.from('links').select('*', { count: 'exact', head: true });
  const { count: siteCount } = await sb.from('backlink_sites').select('*', { count: 'exact', head: true });
  console.log('Links:', linkCount, 'Sites:', siteCount);

  const res = await fetch('https://showtickit.com', { timeout: 10000 });
  const html = await res.text();
  const pathLinks = [];
  const regex = /<a[^>]*href="\/([^"]+)"[^>]*>/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    if (!m[1].startsWith('#') && !m[1].startsWith('javascript')) {
      pathLinks.push(m[1]);
    }
  }
  const unique = [...new Set(pathLinks)];
  console.log('\nshowtickit.com internal links (' + unique.length + '):');
  unique.slice(0, 20).forEach(l => console.log('  /' + l));
}
main().catch(e => console.error(e));
