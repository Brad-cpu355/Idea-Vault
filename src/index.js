// Single Worker entry point: handles /api/* routes itself, and falls back
// to serving static files (public/index.html etc.) via the ASSETS binding
// for everything else. This replaces the old Pages "functions/" convention,
// which plain Workers deployments don't auto-detect.

const WORLD_FIELDS = ['observation', 'hypothesis', 'evidence', 'alternatives', 'indicators'];

function normalizeEntryDetails(details) {
  return {
    type: ['world', 'astronomy'].includes(details?.type) ? details.type : 'technical',
    sources: Object.fromEntries(['papers', 'websites', 'videos'].map(key => [
      key, typeof details?.sources?.[key] === 'string' ? details.sources[key] : ''
    ])),
    world: Object.fromEntries(WORLD_FIELDS.map(key => [
      key, typeof details?.world?.[key] === 'string' ? details.world[key] : ''
    ]))
  };
}

function rowToIdea(row) {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    develop: {
      problem: row.develop_problem || '',
      who: row.develop_who || '',
      how: row.develop_how || '',
      nextStep: row.develop_next_step || '',
      notes: row.develop_notes || ''
    },
    entryDetails: normalizeEntryDetails(JSON.parse(row.entry_details || 'null')),
    aiNotes: JSON.parse(row.ai_notes || '[]')
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function listIdeas(env) {
  try {
    const { results } = await env.DB.prepare(
      'SELECT * FROM ideas ORDER BY created_at DESC'
    ).all();
    return json(results.map(rowToIdea));
  } catch (err) {
    return json({ error: 'Failed to load ideas', detail: String(err) }, 500);
  }
}

async function createIdea(request, env) {
  try {
    const payload = await request.json();
    const title = (payload.title || '').toString().slice(0, 500);
    const body = (payload.body || '').toString();
    const entryDetails = normalizeEntryDetails(payload.entryDetails);

    if (!body.trim()) {
      return json({ error: 'Idea body is required' }, 400);
    }

    const id = 'idea_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const createdAt = Date.now();
    const countRow = await env.DB.prepare('SELECT COUNT(*) as c FROM ideas').first();
    const number = String((countRow?.c || 0) + 1).padStart(4, '0');

    await env.DB.prepare(
      `INSERT INTO ideas
        (id, number, title, body, status, created_at, develop_problem, develop_who, develop_how, develop_next_step, develop_notes, ai_notes, entry_details)
       VALUES (?, ?, ?, ?, 'spark', ?, '', '', '', '', '', '[]', ?)`
    ).bind(id, number, title, body, createdAt, JSON.stringify(entryDetails)).run();

    return json({
      id, number, title, body, status: 'spark', createdAt,
      develop: { problem: '', who: '', how: '', nextStep: '', notes: '' },
      entryDetails,
      aiNotes: []
    });
  } catch (err) {
    return json({ error: 'Failed to create idea', detail: String(err) }, 500);
  }
}

async function updateIdea(id, request, env) {
  try {
    const payload = await request.json();
    const develop = payload.develop || {};

    await env.DB.prepare(
      `UPDATE ideas SET
        title = ?, body = ?, status = ?,
        develop_problem = ?, develop_who = ?, develop_how = ?, develop_next_step = ?, develop_notes = ?,
        ai_notes = ?, entry_details = COALESCE(?, entry_details)
       WHERE id = ?`
    ).bind(
      (payload.title || '').toString().slice(0, 500),
      (payload.body || '').toString(),
      (payload.status || 'spark').toString(),
      (develop.problem || '').toString(),
      (develop.who || '').toString(),
      (develop.how || '').toString(),
      (develop.nextStep || '').toString(),
      (develop.notes || '').toString(),
      JSON.stringify(payload.aiNotes || []),
      payload.entryDetails ? JSON.stringify(normalizeEntryDetails(payload.entryDetails)) : null,
      id
    ).run();

    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Failed to update idea', detail: String(err) }, 500);
  }
}

async function deleteIdea(id, env) {
  try {
    await env.DB.prepare('DELETE FROM ideas WHERE id = ?').bind(id).run();
    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Failed to delete idea', detail: String(err) }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/ideas') {
      if (request.method === 'GET') return listIdeas(env);
      if (request.method === 'POST') return createIdea(request, env);
    }

    const match = url.pathname.match(/^\/api\/ideas\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (request.method === 'PUT') return updateIdea(id, request, env);
      if (request.method === 'DELETE') return deleteIdea(id, env);
    }

    // Everything else: serve the static frontend from /public
    return env.ASSETS.fetch(request);
  }
};

