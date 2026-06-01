import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();
const allowedPriorities = new Set(['low', 'normal', 'high', 'urgent']);
const MAX_TITLE_LENGTH = 255;
const MAX_DESCRIPTION_LENGTH = 5000;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function requireId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Valid card id is required');
  return id;
}

function cleanDueDate(value) {
  if (!value) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw httpError(400, 'Due date must use YYYY-MM-DD format');
  }

  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, 'Due date must be a valid calendar date');
  }

  return value;
}

async function requireColumn(columnId, connection = pool) {
  const [[column]] = await connection.query('SELECT id FROM columns_table WHERE id = ?', [columnId]);
  if (!column) throw httpError(400, 'Column not found');
}

function cleanCardInput(body = {}, partial = false) {
  const input = {};

  if (!partial || body.title !== undefined) {
    if (typeof body.title !== 'string') throw httpError(400, 'Title is required');
    const title = body.title.trim();
    if (!title) throw httpError(400, 'Title is required');
    if (title.length > MAX_TITLE_LENGTH) throw httpError(400, `Title must be ${MAX_TITLE_LENGTH} characters or fewer`);
    input.title = title;
  }

  if (!partial || body.column_id !== undefined) {
    const columnId = Number(body.column_id);
    if (!Number.isInteger(columnId) || columnId < 1) {
      throw httpError(400, 'Valid column_id is required');
    }
    input.column_id = columnId;
  }

  if (!partial || body.description !== undefined) {
    if (body.description != null && typeof body.description !== 'string') {
      throw httpError(400, 'Description must be text');
    }
    const description = body.description?.trim() || null;
    if (description && description.length > MAX_DESCRIPTION_LENGTH) {
      throw httpError(400, `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`);
    }
    input.description = description;
  }

  if (!partial || body.priority !== undefined) {
    const priority = String(body.priority || 'normal').toLowerCase();
    if (!allowedPriorities.has(priority)) {
      throw httpError(400, 'Priority must be low, normal, high, or urgent');
    }
    input.priority = priority;
  }

  if (!partial || body.due_date !== undefined) {
    input.due_date = cleanDueDate(body.due_date);
  }

  return input;
}

async function nextPosition(columnId) {
  const [[row]] = await pool.query('SELECT COALESCE(MAX(position), 0) + 1 AS next_position FROM cards WHERE column_id = ?', [columnId]);
  return row.next_position;
}

router.post('/', async (req, res, next) => {
  try {
    const input = cleanCardInput(req.body);
    await requireColumn(input.column_id);
    const position = await nextPosition(input.column_id);

    const [result] = await pool.query(
      `INSERT INTO cards (column_id, title, description, priority, due_date, position)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.column_id, input.title, input.description, input.priority, input.due_date, position]
    );

    const [[card]] = await pool.query('SELECT * FROM cards WHERE id = ?', [result.insertId]);
    res.status(201).json(card);
  } catch (error) {
    next(error);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const id = requireId(req.params.id);
    if (req.body?.column_id !== undefined) {
      throw httpError(400, 'Use the move endpoint to change a card column');
    }
    const input = cleanCardInput(req.body, true);
    const fields = Object.keys(input);

    if (!fields.length) {
      throw httpError(400, 'No updates provided');
    }

    const setClause = fields.map((field) => `${field} = ?`).join(', ');
    await pool.query(`UPDATE cards SET ${setClause} WHERE id = ?`, [...fields.map((field) => input[field]), id]);

    const [[card]] = await pool.query('SELECT * FROM cards WHERE id = ?', [id]);
    if (!card) throw httpError(404, 'Card not found');

    res.json(card);
  } catch (error) {
    next(error);
  }
});

router.put('/:id/move', async (req, res, next) => {
  let connection;
  try {
    const id = requireId(req.params.id);
    const columnId = Number(req.body.column_id);
    const position = Number(req.body.position ?? 1);

    if (!Number.isInteger(columnId) || columnId < 1) {
      throw httpError(400, 'Valid column_id is required');
    }

    if (!Number.isInteger(position) || position < 1) {
      throw httpError(400, 'Valid position is required');
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [[existingCard]] = await connection.query('SELECT * FROM cards WHERE id = ? FOR UPDATE', [id]);
    if (!existingCard) throw httpError(404, 'Card not found');
    await requireColumn(columnId, connection);

    const [destinationCards] = await connection.query(
      'SELECT id FROM cards WHERE column_id = ? AND id <> ? ORDER BY position ASC, created_at ASC FOR UPDATE',
      [columnId, id]
    );
    const insertionIndex = Math.min(position - 1, destinationCards.length);
    const destinationIds = destinationCards.map((card) => card.id);
    destinationIds.splice(insertionIndex, 0, id);

    for (const [index, cardId] of destinationIds.entries()) {
      await connection.query('UPDATE cards SET column_id = ?, position = ? WHERE id = ?', [columnId, index + 1, cardId]);
    }

    if (existingCard.column_id !== columnId) {
      const [sourceCards] = await connection.query(
        'SELECT id FROM cards WHERE column_id = ? ORDER BY position ASC, created_at ASC FOR UPDATE',
        [existingCard.column_id]
      );
      for (const [index, card] of sourceCards.entries()) {
        await connection.query('UPDATE cards SET position = ? WHERE id = ?', [index + 1, card.id]);
      }
    }

    const [[card]] = await connection.query('SELECT * FROM cards WHERE id = ?', [id]);
    await connection.commit();
    res.json(card);
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const [result] = await pool.query('DELETE FROM cards WHERE id = ?', [requireId(req.params.id)]);
    if (result.affectedRows === 0) {
      throw httpError(404, 'Card not found');
    }
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

export default router;
