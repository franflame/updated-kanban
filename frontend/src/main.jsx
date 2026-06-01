import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
const priorities = ['low', 'normal', 'high', 'urgent'];
const priorityRank = { low: 1, normal: 2, high: 3, urgent: 4 };
const emptyForm = { title: '', description: '', due_date: '', column_id: 1, priority: 'normal' };

function formatDate(dateValue) {
  if (!dateValue) return 'No due date';
  return new Date(dateValue).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function normalizeDateInput(dateValue) {
  return dateValue ? String(dateValue).slice(0, 10) : '';
}

function priorityLabel(priority) {
  return String(priority || 'normal').replace(/^./, (letter) => letter.toUpperCase());
}

function App() {
  const [board, setBoard] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [summary, setSummary] = useState(null);
  const [standupNotes, setStandupNotes] = useState(null);
  const [selectedTags, setSelectedTags] = useState([]);
  const [sortMode, setSortMode] = useState('manual');
  const [isAiNotesCollapsed, setIsAiNotesCollapsed] = useState(false);
  const [loadingBoard, setLoadingBoard] = useState(true);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [loadingStandup, setLoadingStandup] = useState(false);
  const [loadingTags, setLoadingTags] = useState(false);
  const [draggingCardId, setDraggingCardId] = useState(null);
  const [dragOverColumnId, setDragOverColumnId] = useState(null);
  const [dragOverCardId, setDragOverCardId] = useState(null);
  const [dragOverEndColumnId, setDragOverEndColumnId] = useState(null);
  const [error, setError] = useState('');

  const activeTaskCount = useMemo(
    () => board.flatMap((column) => column.cards).filter((card) => columnNameForCard(board, card) !== 'Done').length,
    [board]
  );
  const allTags = useMemo(
    () => [...new Set(board.flatMap((column) => column.cards).flatMap(normalizeCardTags))].sort(),
    [board]
  );

  useEffect(() => {
    setSelectedTags((current) => current.filter((tag) => allTags.includes(tag)));
  }, [allTags]);

  async function fetchBoard({ showLoading = false } = {}) {
    setError('');
    if (showLoading) setLoadingBoard(true);
    try {
      const response = await fetch(`${API_BASE_URL}/board`);
      if (!response.ok) throw new Error('Could not load board');
      const data = await response.json();
      setBoard(data);
      if (data[0]) setForm((current) => ({ ...current, column_id: current.column_id || data[0].id }));
    } catch (err) {
      setError(err.message);
    } finally {
      if (showLoading) setLoadingBoard(false);
    }
  }

  useEffect(() => {
    fetchBoard({ showLoading: true });
  }, []);

  function resetForm() {
    setForm({ ...emptyForm, column_id: board[0]?.id || 1 });
  }

  async function saveCard(event) {
    event.preventDefault();
    setError('');

    const payload = {
      ...form,
      column_id: Number(form.column_id),
      priority: form.priority || 'normal',
      due_date: form.due_date || null
    };

    try {
      const response = await fetch(`${API_BASE_URL}/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Could not save card');
      }
      const newCard = await response.json();
      setBoard((current) => addCardToBoard(current, newCard));
      resetForm();
      setShowCreateForm(false);
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateCard(cardId, updates) {
    setError('');
    const previousBoard = board;
    setBoard((current) => updateCardInBoard(current, cardId, updates));

    try {
      const response = await fetch(`${API_BASE_URL}/cards/${cardId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...updates, due_date: updates.due_date || null })
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Could not update card');
      }
      const savedCard = await response.json();
      setBoard((current) => updateCardInBoard(current, cardId, savedCard));
      return savedCard;
    } catch (err) {
      setBoard(previousBoard);
      setError(err.message);
      throw err;
    }
  }

  async function moveCard(cardId, columnId, targetCardId = null, placeAtEnd = false) {
    const previousBoard = board;
    setError('');
    const nextBoard = moveCardInBoard(board, cardId, Number(columnId), targetCardId, placeAtEnd);
    const destinationColumn = nextBoard.find((column) => column.id === Number(columnId));
    const position = destinationColumn?.cards.findIndex((card) => card.id === cardId) + 1;
    setBoard(nextBoard);

    try {
      const response = await fetch(`${API_BASE_URL}/cards/${cardId}/move`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ column_id: Number(columnId), position })
      });
      if (!response.ok) throw new Error('Could not move card');
      const savedCard = await response.json();
      setBoard((current) => updateCardInBoard(current, cardId, savedCard));
    } catch (err) {
      setBoard(previousBoard);
      setError(err.message);
    }
  }

  function handleCardDragStart(event, cardId) {
    setSortMode('manual');
    setDraggingCardId(cardId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(cardId));
  }

  function handleColumnDragOver(event, columnId) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function handleColumnDragEnter(columnId) {
    setDragOverColumnId((currentColumnId) => (
      currentColumnId === columnId ? currentColumnId : columnId
    ));
    setDragOverCardId(null);
    setDragOverEndColumnId(null);
  }

  async function handleColumnDrop(event, columnId) {
    event.preventDefault();
    const droppedCardId = Number(event.dataTransfer.getData('text/plain') || draggingCardId);
    setDraggingCardId(null);
    setDragOverColumnId(null);
    setDragOverCardId(null);
    setDragOverEndColumnId(null);

    if (!droppedCardId) return;

    const sourceColumn = board.find((column) => column.cards.some((card) => card.id === droppedCardId));
    if (!sourceColumn) return;

    moveCard(droppedCardId, columnId);
  }

  function handleCardDragEnter(event, cardId, columnId) {
    event.stopPropagation();
    if (cardId === draggingCardId) return;
    setDragOverColumnId(columnId);
    setDragOverCardId(cardId);
    setDragOverEndColumnId(null);
  }

  function handleCardDrop(event, columnId, targetCardId) {
    event.preventDefault();
    event.stopPropagation();
    const droppedCardId = Number(event.dataTransfer.getData('text/plain') || draggingCardId);
    setDraggingCardId(null);
    setDragOverColumnId(null);
    setDragOverCardId(null);
    setDragOverEndColumnId(null);

    if (!droppedCardId || droppedCardId === targetCardId) return;
    moveCard(droppedCardId, columnId, targetCardId);
  }

  function handleEndDragEnter(event, columnId) {
    event.stopPropagation();
    setDragOverColumnId(columnId);
    setDragOverCardId(null);
    setDragOverEndColumnId(columnId);
  }

  function handleEndDrop(event, columnId) {
    event.preventDefault();
    event.stopPropagation();
    const droppedCardId = Number(event.dataTransfer.getData('text/plain') || draggingCardId);
    setDraggingCardId(null);
    setDragOverColumnId(null);
    setDragOverCardId(null);
    setDragOverEndColumnId(null);

    if (!droppedCardId) return;
    moveCard(droppedCardId, columnId, null, true);
  }

  function handleDragEnd() {
    setDraggingCardId(null);
    setDragOverColumnId(null);
    setDragOverCardId(null);
    setDragOverEndColumnId(null);
  }

  async function deleteCard(cardId) {
    const previousBoard = board;
    setError('');
    setBoard((current) => removeCardFromBoard(current, cardId));

    try {
      const response = await fetch(`${API_BASE_URL}/cards/${cardId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not delete card');
    } catch (err) {
      setBoard(previousBoard);
      setError(err.message);
    }
  }

  async function generateSummary() {
    setLoadingSummary(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/ai/daily-summary`, {
        method: 'POST'
      });
      if (!response.ok) throw new Error('Could not generate summary');
      const data = await response.json();
      setSummary(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingSummary(false);
    }
  }

  async function generateStandupNotes() {
    setLoadingStandup(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/ai/standup-notes`, {
        method: 'POST'
      });
      if (!response.ok) throw new Error('Could not generate standup notes');
      setStandupNotes(await response.json());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingStandup(false);
    }
  }

  async function generateSmartTags() {
    setLoadingTags(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/ai/smart-tags`, {
        method: 'POST'
      });
      if (!response.ok) throw new Error('Could not generate smart tags');
      const data = await response.json();
      const tagsByCardId = new Map(
        (Array.isArray(data.tagUpdates) ? data.tagUpdates : []).map((update) => [Number(update.id), normalizeCardTags(update)])
      );
      setBoard((current) => current.map((column) => ({
        ...column,
        cards: column.cards.map((card) => ({ ...card, tags: tagsByCardId.get(card.id) || [] }))
      })));
      setSelectedTags([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingTags(false);
    }
  }

  function toggleTagFilter(tag) {
    setSelectedTags((current) => (
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]
    ));
  }

  return (
    <main className="app-shell">
      <header className="hero compact-hero">
        <h1>Simple Kanban Board</h1>
        <p>Track tasks, move cards, and generate a focused daily summary.</p>
      </header>

      {error && <section className="alert">{error}</section>}

      <section className="ai-notes-panel">
        <div className="ai-notes-heading">
          <div>
            <h2>AI Notes</h2>
            <p>Generate a daily briefing, standup notes, or both.</p>
          </div>
          <div className="ai-notes-header-actions">
            {!isAiNotesCollapsed && (
              <div className="ai-notes-actions">
                <button className="summary-button" onClick={generateSummary} disabled={loadingSummary}>
                  {loadingSummary ? 'Summarizing...' : 'Generate daily summary'}
                </button>
                <button className="summary-button" onClick={generateStandupNotes} disabled={loadingStandup}>
                  {loadingStandup ? 'Generating...' : 'Generate standup notes'}
                </button>
              </div>
            )}
            <button
              type="button"
              className="collapse-button"
              aria-expanded={!isAiNotesCollapsed}
              aria-controls="ai-notes-content"
              onClick={() => setIsAiNotesCollapsed((value) => !value)}
            >
              {isAiNotesCollapsed ? 'Show' : 'Hide'}
            </button>
          </div>
        </div>
        {!isAiNotesCollapsed && <div id="ai-notes-content" className={`ai-notes-results ${summary && standupNotes ? 'has-both' : ''}`}>
          {summary && (
            <section className="ai-note-result">
              <h3>Daily Summary</h3>
              <p>{summary.summary}</p>
              <div className="summary-meta-row">
                {summary.source && <span className="source-pill">Source: {summary.source}</span>}
              </div>
              <SummaryDetails summary={summary} />
            </section>
          )}
          {standupNotes && (
            <section className="ai-note-result">
              <h3>Standup Notes</h3>
              <StandupDetails notes={standupNotes} />
            </section>
          )}
          {!summary && !standupNotes && (
            <p className="ai-notes-empty">
              You have {activeTaskCount} active task{activeTaskCount === 1 ? '' : 's'}. Choose either update when you need it.
            </p>
          )}
        </div>}
      </section>

      <section className="controls-panel">
        <div className="control-group">
          <span className="control-label">Board order</span>
          <div className="segmented-control" aria-label="Sort cards">
            <button className={sortMode === 'manual' ? 'active' : ''} onClick={() => setSortMode('manual')}>Manual</button>
            <button className={sortMode === 'urgency' ? 'active' : ''} onClick={() => setSortMode('urgency')}>Urgency</button>
            <button className={sortMode === 'dueDate' ? 'active' : ''} onClick={() => setSortMode('dueDate')}>Due date</button>
          </div>
        </div>

        <div className="control-group create-control">
          <button className="secondary-button" onClick={() => setShowCreateForm((value) => !value)}>
            {showCreateForm ? 'Close card form' : 'Make a card'}
          </button>
        </div>

        <div className="smart-tags-controls">
          <div className="smart-tags-heading">
            <div>
              <span className="control-label">Smart tags</span>
              <p>Group related work and filter the board by shared themes.</p>
            </div>
            <button className="secondary-button" onClick={generateSmartTags} disabled={loadingTags}>
              {loadingTags ? 'Tagging...' : 'Generate smart tags'}
            </button>
          </div>
          {allTags.length > 0 && (
            <div className="tag-filter-row" aria-label="Filter cards by tag">
              <span className="control-label">Filter cards</span>
              {allTags.map((tag) => (
                <TagButton key={tag} tag={tag} active={selectedTags.includes(tag)} onClick={() => toggleTagFilter(tag)} />
              ))}
              {selectedTags.length > 0 && (
                <button type="button" className="clear-filters-button" onClick={() => setSelectedTags([])}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>

        {showCreateForm && (
          <form className="card-form" onSubmit={saveCard}>
            <label>
              Title
              <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Task title" required />
            </label>
            <label>
              Description
              <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What needs to happen?" />
            </label>
            <label>
              Priority
              <select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                {priorities.map((priority) => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
              </select>
            </label>
            <label>
              Due date
              <input type="date" value={form.due_date} onChange={(event) => setForm({ ...form, due_date: event.target.value })} />
            </label>
            <label>
              Column
              <select value={form.column_id} onChange={(event) => setForm({ ...form, column_id: Number(event.target.value) })}>
                {board.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
            </label>
            <div className="form-actions">
              <button type="submit">Add card</button>
              <button type="button" className="ghost" onClick={() => { resetForm(); setShowCreateForm(false); }}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      {loadingBoard ? <p className="loading">Loading board...</p> : (
        <section className="board">
          {board.map((column) => {
            const cards = getSortedCards(filterCardsByTags(column.cards, selectedTags), sortMode);
            return (
              <article
                className={`column ${dragOverColumnId === column.id ? 'column-drop-target' : ''}`}
                key={column.id}
                onDragOver={(event) => handleColumnDragOver(event, column.id)}
                onDragEnter={() => handleColumnDragEnter(column.id)}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDragOverColumnId(null);
                }}
                onDrop={(event) => handleColumnDrop(event, column.id)}
              >
                <div className="column-header">
                  <h2>{column.name}</h2>
                  <span>{selectedTags.length ? `${cards.length}/${column.cards.length}` : column.cards.length}</span>
                </div>
                <div className="cards">
                  {cards.length === 0 && <p className="empty-column">{selectedTags.length ? 'No cards match the selected tags.' : 'No cards yet.'}</p>}
                  {cards.map((card) => (
                    <TaskCard
                      key={card.id}
                      card={card}
                      isDone={column.name === 'Done'}
                      onUpdate={updateCard}
                      onDelete={deleteCard}
                      onDragStart={handleCardDragStart}
                      onDragEnd={handleDragEnd}
                      onDragEnter={(event) => handleCardDragEnter(event, card.id, column.id)}
                      onDrop={(event) => handleCardDrop(event, column.id, card.id)}
                      isDragging={draggingCardId === card.id}
                      isDropTarget={dragOverCardId === card.id}
                      selectedTags={selectedTags}
                      onToggleTag={toggleTagFilter}
                    />
                  ))}
                  {draggingCardId && (
                    <div
                      className={`card-drop-end ${dragOverEndColumnId === column.id ? 'active' : ''}`}
                      onDragOver={(event) => handleColumnDragOver(event, column.id)}
                      onDragEnter={(event) => handleEndDragEnter(event, column.id)}
                      onDrop={(event) => handleEndDrop(event, column.id)}
                    >
                      Drop at end
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}

function SummaryDetails({ summary }) {
  const order = Array.isArray(summary.suggestedOrder) ? summary.suggestedOrder : [];
  return (
    <div className="summary-order">
      <h3>Suggested order</h3>
      {order.length ? (
        <ol>
          {order.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
        </ol>
      ) : (
        <p>No suggested order yet.</p>
      )}
    </div>
  );
}

function StandupDetails({ notes }) {
  return (
    <>
      <div className="standup-grid">
        <StandupSection title="Completed" items={notes.completed} emptyText="No completed work listed." />
        <StandupSection title="In Progress" items={notes.inProgress} emptyText="No active work listed." />
        <StandupSection title="Blockers" items={notes.blockers} emptyText="No clear blockers." />
      </div>
      {notes.source && <span className="source-pill">Source: {notes.source}</span>}
    </>
  );
}

function StandupSection({ title, items, emptyText }) {
  const notes = Array.isArray(items) ? items : [];
  return (
    <div className="standup-section">
      <h3>{title}</h3>
      {notes.length ? (
        <ul>
          {notes.map((note, index) => <li key={`${note}-${index}`}>{note}</li>)}
        </ul>
      ) : (
        <p>{emptyText}</p>
      )}
    </div>
  );
}

function TagButton({ tag, active, onClick }) {
  return (
    <button type="button" className={`tag-button ${active ? 'active' : ''}`} aria-pressed={active} onClick={onClick}>
      {tag}
    </button>
  );
}

function TaskCard({ card, isDone, onUpdate, onDelete, onDragStart, onDragEnd, onDragEnter, onDrop, isDragging, isDropTarget, selectedTags, onToggleTag }) {
  const [isEditing, setIsEditing] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [draft, setDraft] = useState(cardToDraft(card));
  const actionsRef = useRef(null);
  const priorityClass = `priority-${card.priority || 'normal'}`;
  const tags = normalizeCardTags(card);

  useEffect(() => {
    if (!isEditing) setDraft(cardToDraft(card));
  }, [card, isEditing]);

  useEffect(() => {
    if (!showActions) return undefined;

    function closeActions(event) {
      if (!actionsRef.current?.contains(event.target)) setShowActions(false);
    }

    document.addEventListener('pointerdown', closeActions);
    return () => document.removeEventListener('pointerdown', closeActions);
  }, [showActions]);

  async function saveInlineEdit(event) {
    event.preventDefault();
    await onUpdate(card.id, {
      title: draft.title,
      description: draft.description,
      priority: draft.priority,
      due_date: draft.due_date || null
    });
    setIsEditing(false);
  }

  return (
    <article
      className={`task-card ${priorityClass} ${isDone ? 'task-card-done' : ''} ${isDragging ? 'dragging' : ''} ${isDropTarget ? 'card-drop-target' : ''} ${isEditing ? 'task-card-editing' : ''}`}
      draggable={!isEditing}
      onDragStart={(event) => onDragStart(event, card.id)}
      onDragEnd={onDragEnd}
      onDragOver={(event) => event.preventDefault()}
      onDragEnter={onDragEnter}
      onDrop={onDrop}
    >
      {isEditing ? (
        <form className="inline-edit-form" onSubmit={saveInlineEdit}>
          <input className="inline-title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required />
          <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Description" />
          <div className="inline-grid">
            <label>
              Priority
              <select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}>
                {priorities.map((priority) => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
              </select>
            </label>
            <label>
              Due date
              <input type="date" value={draft.due_date} onChange={(event) => setDraft({ ...draft, due_date: event.target.value })} />
            </label>
          </div>
          <div className="card-actions inline-actions">
            <button type="submit">Save</button>
            <button type="button" className="ghost" onClick={() => { setDraft(cardToDraft(card)); setIsEditing(false); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          <div className="task-topline">
            <span className="priority-pill">{priorityLabel(card.priority)}</span>
            <span className="due-date">{formatDate(card.due_date)}</span>
          </div>
          <h3>{card.title}</h3>
          <p>{card.description || 'No description provided.'}</p>
          {tags.length > 0 && (
            <div className="card-tags" aria-label={`Tags for ${card.title}`}>
              {tags.map((tag) => (
                <TagButton key={tag} tag={tag} active={selectedTags.includes(tag)} onClick={() => onToggleTag(tag)} />
              ))}
            </div>
          )}
          <div className="card-menu" ref={actionsRef}>
            <button
              type="button"
              className="card-menu-trigger"
              aria-label={`Actions for ${card.title}`}
              aria-expanded={showActions}
              onClick={() => setShowActions((value) => !value)}
            >
              ...
            </button>
            {showActions && (
              <div className="card-menu-popover">
                <button type="button" onClick={() => { setShowActions(false); setIsEditing(true); }}>Edit</button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    setShowActions(false);
                    if (window.confirm(`Delete "${card.title}"?`)) onDelete(card.id);
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </article>
  );
}

function cardToDraft(card) {
  return {
    title: card.title || '',
    description: card.description || '',
    priority: card.priority || 'normal',
    due_date: normalizeDateInput(card.due_date)
  };
}

function normalizeCardTags(card) {
  let tags = card?.tags;
  if (typeof tags === 'string') {
    try {
      tags = JSON.parse(tags);
    } catch {
      tags = [];
    }
  }
  return Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string' && tag) : [];
}

function filterCardsByTags(cards, selectedTags) {
  if (!selectedTags.length) return cards;
  return cards.filter((card) => normalizeCardTags(card).some((tag) => selectedTags.includes(tag)));
}

function getSortedCards(cards, sortMode) {
  if (sortMode === 'urgency') {
    return [...cards].sort(compareByUrgency);
  }

  if (sortMode === 'dueDate') {
    return [...cards].sort(compareByDueDate);
  }

  return cards;
}

function compareByUrgency(a, b) {
  const priorityDelta = (priorityRank[b.priority] || priorityRank.normal) - (priorityRank[a.priority] || priorityRank.normal);
  return priorityDelta || compareByDueDate(a, b);
}

function compareByDueDate(a, b) {
  if (a.due_date && b.due_date) return new Date(a.due_date) - new Date(b.due_date);
  if (a.due_date) return -1;
  if (b.due_date) return 1;
  return a.position - b.position;
}

function columnNameForCard(board, card) {
  return board.find((column) => column.id === card.column_id)?.name || '';
}

function addCardToBoard(board, card) {
  return board.map((column) => (
    column.id === card.column_id
      ? { ...column, cards: [...column.cards, card] }
      : column
  ));
}

function updateCardInBoard(board, cardId, updates) {
  return board.map((column) => ({
    ...column,
    cards: column.cards.map((card) => card.id === cardId ? { ...card, ...updates } : card)
  }));
}

function removeCardFromBoard(board, cardId) {
  return board.map((column) => ({ ...column, cards: column.cards.filter((card) => card.id !== cardId) }));
}

function moveCardInBoard(board, cardId, columnId, targetCardId = null, placeAtEnd = false) {
  let movedCard = null;
  const withoutCard = board.map((column) => {
    const remaining = [];
    for (const card of column.cards) {
      if (card.id === cardId) movedCard = { ...card, column_id: columnId };
      else remaining.push(card);
    }
    return { ...column, cards: remaining };
  });

  if (!movedCard) return board;
  return withoutCard.map((column) => (
    column.id === columnId
      ? { ...column, cards: insertCard(column.cards, movedCard, targetCardId, placeAtEnd) }
      : column
  ));
}

function insertCard(cards, movedCard, targetCardId, placeAtEnd) {
  const insertionIndex = placeAtEnd
    ? cards.length
    : Math.max(0, cards.findIndex((card) => card.id === targetCardId));
  const nextCards = [...cards];
  nextCards.splice(insertionIndex, 0, movedCard);
  return nextCards.map((card, index) => ({ ...card, position: index + 1 }));
}

createRoot(document.getElementById('root')).render(<App />);
