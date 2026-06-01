import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();
const AI_TIMEOUT_MS = 5000;

function formatDate(value) {
  if (!value) return null;
  return new Date(value).toISOString().slice(0, 10);
}

function localFallbackSummary(tasks) {
  const suggestedOrder = [...tasks]
    .sort((a, b) => {
      if (a.dueDate && b.dueDate) return new Date(a.dueDate) - new Date(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a.id - b.id;
    })
    .slice(0, 8)
    .map((task) => task.title);

  const topTask = suggestedOrder[0];
  const activeStatuses = [...new Set(tasks.map((task) => task.status))].join(', ');

  return {
    source: 'local-fallback',
    summary: tasks.length
      ? `You have ${tasks.length} active task${tasks.length === 1 ? '' : 's'} across ${activeStatuses}. Start with ${topTask || 'the next task'}, then use due dates and dependencies to decide what can wait.`
      : 'There are no active tasks outside Done. You are clear for now.',
    suggestedOrder
  };
}

function localFallbackStandup(tasks) {
  const toStandupLine = (lead, task) => {
    const description = task.description.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
    const detail = description.length > 72
      ? `${description.slice(0, 72).replace(/\s+\S*$/, '')}...`
      : description;
    const punctuation = detail.endsWith('...') ? '' : '.';
    return `${lead} ${task.title}${detail ? `: ${detail}` : ''}${punctuation}`;
  };
  const done = tasks
    .filter((task) => task.status === 'Done')
    .slice(0, 4)
    .map((task) => toStandupLine('We completed', task));
  const inProgress = tasks
    .filter((task) => task.status === 'In Progress')
    .slice(0, 4)
    .map((task) => toStandupLine("We're working on", task));
  const nextUp = tasks
    .filter((task) => task.status === 'To Do')
    .slice(0, 3)
    .map((task) => toStandupLine("Next, we'll work on", task));

  return {
    source: 'local-fallback',
    completed: done.length ? done : ['No recently completed tasks are shown on the board.'],
    inProgress: [...inProgress, ...nextUp].slice(0, 5),
    blockers: []
  };
}

function localFallbackTags(tasks) {
  const tagRules = [
    ['ai', /\bai\b|gemini|summary|standup|smart tag|fallback/i],
    ['backend', /backend|api|endpoint|route|server|payload/i],
    ['database', /database|mysql|seed|backup|restore/i],
    ['docker', /docker|container|environment|compose/i],
    ['documentation', /document|readme|notes|checklist|script/i],
    ['payments', /payment|checkout/i],
    ['testing', /test|verify|validate|smoke|review/i],
    ['ux', /styling|layout|responsive|mobile|focus|keyboard|accessibility|empty state|overflow/i]
  ];
  const matchingTags = new Map(tasks.map((task) => {
    const text = `${task.title} ${task.description}`;
    return [task.id, tagRules.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag)];
  }));
  const tagCounts = new Map();

  for (const tags of matchingTags.values()) {
    for (const tag of tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
  }

  return tasks
    .map((task) => ({
      id: task.id,
      tags: matchingTags.get(task.id).filter((tag) => tagCounts.get(tag) > 1).slice(0, 3)
    }))
    .filter((update) => update.tags.length);
}

function cleanJsonText(text) {
  return text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
}

function cleanString(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function cleanStringArray(value, { maxItems, maxLength }) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanString(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeSummary(summary) {
  const text = cleanString(summary?.summary, 1200);
  if (!text || !Array.isArray(summary.suggestedOrder)) throw new Error('Gemini returned an invalid summary');

  return {
    source: summary.source,
    summary: text,
    suggestedOrder: cleanStringArray(summary.suggestedOrder, { maxItems: 20, maxLength: 255 })
  };
}

function sanitizeStandup(notes) {
  if (![notes?.completed, notes?.inProgress, notes?.blockers].every(Array.isArray)) {
    throw new Error('Gemini returned invalid standup notes');
  }

  return {
    source: notes.source,
    completed: cleanStringArray(notes.completed, { maxItems: 4, maxLength: 180 }),
    inProgress: cleanStringArray(notes.inProgress, { maxItems: 5, maxLength: 180 }),
    blockers: cleanStringArray(notes.blockers, { maxItems: 3, maxLength: 180 })
  };
}

function buildSummaryPrompt(tasks) {
  const promptTasks = tasks.map(({ title, description, dueDate, status }) => ({ title, description, dueDate, status }));
  return `Summarize today's active Kanban tasks in 2-3 sentences and suggest an order of work. Return only JSON with keys "summary" and "suggestedOrder". Use task titles, descriptions, due dates, and statuses.\nTasks: ${JSON.stringify(promptTasks)}`;
}

function buildStandupPrompt(tasks) {
  const promptTasks = tasks.map(({ title, description, dueDate, status }) => ({ title, description, dueDate, status }));
  return `Write brief, natural spoken standup notes from this Kanban board. Return only JSON with keys "completed", "inProgress", and "blockers". Each value must be an array of short strings. Make each string one conversational sentence of at most 22 words, not just a task title. Add one useful concrete detail from the description when available. Mention a due date only when it adds useful context. Do not invent progress or blockers. Use Done tasks for completed, In Progress and To Do tasks for inProgress, and include blockers only when clearly supported by the task text. Return at most four completed items, five inProgress items, and three blockers. Keep the full response brief.\nTasks: ${JSON.stringify(promptTasks)}`;
}

function buildSmartTagsPrompt(tasks) {
  const promptTasks = tasks.map(({ id, title, description, status }) => ({ id, title, description, status }));
  return `Suggest useful shared tags for these Kanban cards. Return only JSON with key "tagUpdates", an array of objects with keys "id" and "tags". Tags must be short lowercase labels. Add zero to three tags per card. Prefer reusable themes that connect multiple cards, omit weak or one-off tags, and omit cards that need no tags. Do not invent details.\nTasks: ${JSON.stringify(promptTasks)}`;
}

async function callGemini(tasks, buildPrompt, { maxOutputTokens = 256 } = {}) {
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL || 'gemini-2.5-flash-lite';

  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: buildPrompt(tasks) }]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 }
      }
    })
  });

  if (!response.ok) {
    const text = (await response.text()).slice(0, 500);
    throw new Error(`Gemini error: ${response.status} ${text}`);
  }

  const data = await response.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) throw new Error('Gemini returned no content');

  return {
    source: 'gemini',
    ...JSON.parse(cleanJsonText(content))
  };
}

async function callAiProvider(tasks, buildPrompt, options) {
  const provider = process.env.AI_PROVIDER || 'gemini';
  if (provider === 'gemini') return callGemini(tasks, buildPrompt, options);
  return null;
}

function normalizeTag(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
}

function sanitizeTagUpdates(rawUpdates, tasks) {
  if (!Array.isArray(rawUpdates)) return [];

  const taskIds = new Set(tasks.map((task) => Number(task.id)));
  const updates = [];

  for (const rawUpdate of rawUpdates) {
    const id = Number(rawUpdate?.id);
    if (!taskIds.has(id) || !Array.isArray(rawUpdate.tags)) continue;

    const tags = [...new Set(rawUpdate.tags.map(normalizeTag).filter(Boolean))].slice(0, 3);
    if (tags.length) updates.push({ id, tags });
  }

  const tagCounts = new Map();
  for (const update of updates) {
    for (const tag of update.tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
  }

  return updates
    .map((update) => ({ ...update, tags: update.tags.filter((tag) => tagCounts.get(tag) > 1) }))
    .filter((update) => update.tags.length);
}

async function replaceCardTags(tagUpdates) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    await connection.query('UPDATE cards SET tags = NULL');
    for (const update of tagUpdates) {
      await connection.query('UPDATE cards SET tags = ? WHERE id = ?', [JSON.stringify(update.tags), update.id]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function loadTasks({ includeDone = false } = {}) {
  const [rows] = await pool.query(`
      SELECT cards.id, cards.title, cards.description, cards.due_date, columns_table.name AS status
      FROM cards
      JOIN columns_table ON columns_table.id = cards.column_id
      ${includeDone ? '' : "WHERE columns_table.name <> 'Done'"}
      ORDER BY columns_table.position ASC, cards.position ASC, cards.created_at ASC
    `);

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: String(row.description || '').slice(0, 240),
    dueDate: formatDate(row.due_date),
    status: row.status
  }));
}

router.post('/daily-summary', async (_req, res, next) => {
  try {
    const tasks = await loadTasks();

    try {
      const aiSummary = tasks.length ? await callAiProvider(tasks, buildSummaryPrompt) : null;
      if (aiSummary) return res.json(sanitizeSummary(aiSummary));
    } catch (aiError) {
      console.warn('Falling back to local summary:', aiError.message);
    }

    res.json(localFallbackSummary(tasks));
  } catch (error) {
    next(error);
  }
});

router.post('/standup-notes', async (_req, res, next) => {
  try {
    const tasks = await loadTasks({ includeDone: true });

    try {
      const standupNotes = tasks.length
        ? await callAiProvider(tasks, buildStandupPrompt, { maxOutputTokens: 384 })
        : null;
      if (standupNotes) return res.json(sanitizeStandup(standupNotes));
    } catch (aiError) {
      console.warn('Falling back to local standup notes:', aiError.message);
    }

    res.json(localFallbackStandup(tasks));
  } catch (error) {
    next(error);
  }
});

router.post('/smart-tags', async (_req, res, next) => {
  try {
    const tasks = await loadTasks({ includeDone: true });
    let source = 'local-fallback';
    let tagUpdates;

    try {
      const aiTags = tasks.length
        ? await callAiProvider(tasks, buildSmartTagsPrompt, { maxOutputTokens: 1024 })
        : null;
      if (aiTags) {
        source = aiTags.source;
        tagUpdates = sanitizeTagUpdates(aiTags.tagUpdates, tasks);
      }
    } catch (aiError) {
      console.warn('Falling back to local smart tags:', aiError.message);
    }

    tagUpdates ??= localFallbackTags(tasks);
    await replaceCardTags(tagUpdates);
    res.json({ source, tagUpdates });
  } catch (error) {
    next(error);
  }
});

export default router;
