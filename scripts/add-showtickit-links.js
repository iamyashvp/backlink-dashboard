const { createClient } = require('@supabase/supabase-js');
const key = 'sb_publishable_MnkPy1_l06ZfK0xjUSFHiw_CyejMXmM';
const url = 'https://hsjzqzcycfzbciblbmow.supabase.co';
const sb = createClient(url, key);

const pages = [
  { path: '/', title: 'ShowTickIt - Home' },
  { path: '/events/comedy-shows', title: 'Comedy Shows' },
  { path: '/events/sports', title: 'Sports Events' },
  { path: '/events/music-concerts', title: 'Music Concerts' },
  { path: '/events/theatre-plays', title: 'Theatre Plays' },
  { path: '/events/workshops-learning', title: 'Workshops & Learning' },
  { path: '/events/festivals-experiences', title: 'Festivals & Experiences' },
  { path: '/events/theme-parks-thrills', title: 'Theme Parks & Thrills' },
  { path: '/movies', title: 'Movies' },
  { path: '/events/events', title: 'All Events' },
  { path: '/page/blogs', title: 'Blogs' },
  { path: '/page/news', title: 'News' },
  { path: '/page/about-us', title: 'About Us' },
  { path: '/contact', title: 'Contact Us' }
];

async function main() {
  const { data: existing } = await sb.from('links').select('url');
  const existingUrls = new Set(existing?.map(l => l.url) || []);

  let added = 0;
  for (const page of pages) {
    const fullUrl = 'https://showtickit.com' + page.path;
    if (existingUrls.has(fullUrl)) continue;
    await sb.from('links').insert({
      url: fullUrl,
      title: page.title,
      category: 'link',
      source: 'sitemap',
      notes: 'From showtickit.com'
    });
    added++;
  }

  const { count } = await sb.from('links').select('*', { count: 'exact', head: true });
  console.log(`Added ${added} showtickit links. Total links now: ${count}`);
}
main().catch(e => console.error(e));
