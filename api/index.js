const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const cors = require('cors');
const path = require('path');
const fs = require('fs');

const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    const [key, ...rest] = line.split('=');
    if (key && !key.startsWith('#')) {
      process.env[key.trim()] = rest.join('=').trim();
    }
  }
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.warn('WARNING: SUPABASE_URL and SUPABASE_ANON_KEY must be set');
}
const supabase = createClient(supabaseUrl || '', supabaseKey || '');
const API_KEY = process.env.API_KEY || 'backlink-dashboard-key-2024';

function requireAuth(req, res, next) {
  const key = req.headers['x-api-key'];
  if (req.path.startsWith('/api/trigger-submit') && key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.path.startsWith('/api/links/bulk') && key !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.use(requireAuth);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/dashboard', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];

    const { count: totalLinks } = await supabase
      .from('links')
      .select('*', { count: 'exact', head: true });

    const { count: totalSites } = await supabase
      .from('backlink_sites')
      .select('*', { count: 'exact', head: true });

    const { data: todaySubs } = await supabase
      .from('submissions')
      .select('status')
      .eq('date', today);

    const todayStats = {
      pending: todaySubs?.filter(s => s.status === 'pending').length || 0,
      submitted: todaySubs?.filter(s => s.status === 'submitted').length || 0,
      failed: todaySubs?.filter(s => s.status === 'failed').length || 0,
      error: todaySubs?.filter(s => s.status === 'error').length || 0,
      total: todaySubs?.length || 0
    };

    const { count: totalSubs } = await supabase
      .from('submissions')
      .select('*', { count: 'exact', head: true });

    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0];
    const { data: recentSubs } = await supabase
      .from('submissions')
      .select('date, status')
      .gte('date', sevenDaysAgo)
      .order('date', { ascending: false });

    const dailyStats = {};
    for (const sub of recentSubs || []) {
      if (!dailyStats[sub.date]) dailyStats[sub.date] = { total: 0, submitted: 0, failed: 0, pending: 0 };
      dailyStats[sub.date].total++;
      dailyStats[sub.date][sub.status]++;
    }

    const { count: scannedCount } = await supabase
      .from('links')
      .select('*', { count: 'exact', head: true })
      .eq('source', 'sitemap');

    res.json({
      totalLinks,
      totalSites,
      totalSubmissions: totalSubs,
      todayStats,
      dailyStats: Object.entries(dailyStats).map(([date, stats]) => ({ date, ...stats })),
      scannedLinks: scannedCount
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/links', async (req, res) => {
  try {
    const { category, source } = req.query;
    let query = supabase.from('links').select('*').order('created_at', { ascending: false });
    if (category) query = query.eq('category', category);
    if (source) query = query.eq('source', source);
    const { data, error } = await query;
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/links', async (req, res) => {
  try {
    const { url, title, category, source, notes } = req.body;
    if (!url || !title || !category) {
      return res.status(400).json({ error: 'url, title, and category are required' });
    }
    const { data: existing } = await supabase
      .from('links')
      .select('id')
      .eq('url', url)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({ error: 'Link already exists', link: existing });
    }

    const { data, error } = await supabase
      .from('links')
      .insert({ url, title, category, source: source || 'manual', notes: notes || '' })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/links/bulk', async (req, res) => {
  try {
    const { links: newLinks, source } = req.body;
    if (!newLinks?.length) {
      return res.status(400).json({ error: 'links array is required' });
    }

    const { data: existing } = await supabase
      .from('links')
      .select('url');
    const existingUrls = new Set(existing?.map(l => l.url) || []);

    const toInsert = newLinks
      .filter(l => l.url && l.title)
      .filter(l => !existingUrls.has(l.url))
      .map(l => ({
        url: l.url,
        title: l.title,
        category: l.category || 'link',
        source: source || 'sitemap',
        notes: l.notes || ''
      }));

    if (toInsert.length === 0) {
      return res.json({ inserted: 0, skipped: newLinks.length, message: 'All links already exist' });
    }

    const { data, error } = await supabase
      .from('links')
      .insert(toInsert)
      .select();
    if (error) throw error;
    res.status(201).json({ inserted: data.length, skipped: newLinks.length - toInsert.length, links: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/links/:id', async (req, res) => {
  try {
    const { url, title, category, notes } = req.body;
    const { data, error } = await supabase
      .from('links')
      .update({ url, title, category, notes, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/links/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('links').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sites', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('backlink_sites')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sites', async (req, res) => {
  try {
    const { name, url, submit_url, category, notes } = req.body;
    if (!name || !url || !submit_url) {
      return res.status(400).json({ error: 'name, url, and submit_url are required' });
    }
    const { data, error } = await supabase
      .from('backlink_sites')
      .insert({ name, url, submit_url, category: category || '', notes: notes || '' })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/sites/:id', async (req, res) => {
  try {
    const { name, url, submit_url, category, notes } = req.body;
    const { data, error } = await supabase
      .from('backlink_sites')
      .update({ name, url, submit_url, category, notes })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sites/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('backlink_sites').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/submissions', async (req, res) => {
  try {
    const { date, status, limit = 100, offset = 0 } = req.query;
    let query = supabase
      .from('submissions')
      .select('*, links!inner(url, title, category), backlink_sites!inner(name, url, submit_url)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(Number(offset), Number(offset) + Number(limit) - 1);

    if (date) query = query.eq('date', date);
    if (status) query = query.eq('status', status);

    const { data, error, count } = await query;
    if (error) throw error;
    res.json({ data: data || [], total: count || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/submissions/pending', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const { data, error } = await supabase
      .from('submissions')
      .select('*, links(url, title, category), backlink_sites(name, url, submit_url)')
      .eq('date', today)
      .eq('status', 'pending')
      .limit(50);
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/submissions/create-daily', async (req, res) => {
  try {
    const { date } = req.body;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const { data: links } = await supabase.from('links').select('id');
    const { data: sites } = await supabase.from('backlink_sites').select('id');

    if (!links?.length) return res.status(400).json({ error: 'No links found' });
    if (!sites?.length) return res.status(400).json({ error: 'No backlink sites found' });

    const { data: existing } = await supabase
      .from('submissions')
      .select('link_id, site_id')
      .eq('date', targetDate);

    const existingSet = new Set(existing?.map(s => `${s.link_id}-${s.site_id}`) || []);

    const newSubs = [];
    for (const link of links) {
      for (const site of sites) {
        if (!existingSet.has(`${link.id}-${site.id}`)) {
          newSubs.push({ link_id: link.id, site_id: site.id, date: targetDate, status: 'pending' });
        }
      }
    }

    if (newSubs.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < newSubs.length; i += CHUNK) {
        const { error } = await supabase.from('submissions').insert(newSubs.slice(i, i + CHUNK));
        if (error) throw error;
      }
    }

    res.json({ created: newSubs.length, totalCombinations: links.length * sites.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/submissions/:id', async (req, res) => {
  try {
    const { status, error_msg } = req.body;
    const updateData = { status };
    if (status === 'submitted') updateData.submitted_at = new Date().toISOString();
    if (error_msg) updateData.error_msg = error_msg;

    const { data, error } = await supabase
      .from('submissions')
      .update(updateData)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/trigger-submit', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];

    const { data: links } = await supabase.from('links').select('id');
    const { data: sites } = await supabase.from('backlink_sites').select('id');

    if (links?.length && sites?.length) {
      const { data: existing } = await supabase
        .from('submissions')
        .select('link_id, site_id')
        .eq('date', today);

      const existingSet = new Set(existing?.map(s => `${s.link_id}-${s.site_id}`) || []);
      const newSubs = [];

      for (const link of links) {
        for (const site of sites) {
          if (!existingSet.has(`${link.id}-${site.id}`)) {
            newSubs.push({ link_id: link.id, site_id: site.id, date: today, status: 'pending' });
          }
        }
      }

      if (newSubs.length > 0) {
        const CHUNK = 500;
        for (let i = 0; i < newSubs.length; i += CHUNK) {
          await supabase.from('submissions').insert(newSubs.slice(i, i + CHUNK));
        }
      }
    }

    const { data: pending } = await supabase
      .from('submissions')
      .select('id', { count: 'exact' })
      .eq('date', today)
      .eq('status', 'pending');

    res.json({ message: 'Trigger received', pendingCount: pending?.length || 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/submissions/by-date', async (req, res) => {
  try {
    const { date } = req.query;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const { data, error } = await supabase
      .from('submissions')
      .select('*, links(url, title, category), backlink_sites(name, url)')
      .eq('date', targetDate)
      .order('status');
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

if (require.main === module) {
  const PORT = process.env.PORT || 3005;
  app.listen(PORT, () => {
    console.log(`Backlink Dashboard running on http://localhost:${PORT}`);
    console.log(`API: http://localhost:${PORT}/api/health`);
  });
}

module.exports = app;
