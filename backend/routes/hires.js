/* =============================================
   HIRES ROUTES — Hire Workers for Projects
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryAll, queryOne, execute } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/hire
   Body: { project_id, worker_id }
   ───────────────────────────────────────────── */
router.post('/', (req, res) => {
  try {
    const { project_id, worker_id } = req.body;

    if (!project_id) {
      return res.status(400).json({ error: 'project_id is required' });
    }
    if (!worker_id) {
      return res.status(400).json({ error: 'worker_id is required' });
    }

    // Check project exists and is open
    const project = queryOne('SELECT * FROM projects WHERE id = ?', [project_id]);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    if (project.status !== 'open') {
      return res.status(400).json({ error: `Project is not open (current status: ${project.status})` });
    }

    // Check worker exists
    const worker = queryOne('SELECT id FROM users WHERE id = ?', [worker_id]);
    if (!worker) {
      return res.status(404).json({ error: 'Worker not found' });
    }

    // Prevent self-hire
    if (project.client_id === worker_id) {
      return res.status(400).json({ error: 'Cannot hire yourself' });
    }

    // Check for duplicate hire
    const existingHire = queryOne(
      `SELECT id FROM hires
       WHERE project_id = ? AND worker_id = ? AND status IN ('pending', 'accepted')`,
      [project_id, worker_id]
    );
    if (existingHire) {
      return res.status(409).json({ error: 'Hire request already exists for this worker and project' });
    }

    const hireId = uuidv4();

    // Create hire and update project status
    execute('INSERT INTO hires (id, project_id, worker_id) VALUES (?, ?, ?)', [hireId, project_id, worker_id]);
    execute('UPDATE projects SET status = ? WHERE id = ?', ['in_progress', project_id]);

    const hire = queryOne('SELECT * FROM hires WHERE id = ?', [hireId]);

    res.status(201).json({
      message: 'Hire request sent successfully',
      hire
    });

  } catch (err) {
    console.error('[HIRES] Create error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   PATCH /api/hire/:id
   Body: { status } → 'accepted' | 'rejected' | 'completed'
   ───────────────────────────────────────────── */
router.patch('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = ['accepted', 'rejected', 'completed'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        error: `status must be one of: ${validStatuses.join(', ')}`
      });
    }

    const hire = queryOne('SELECT * FROM hires WHERE id = ?', [id]);
    if (!hire) {
      return res.status(404).json({ error: 'Hire not found' });
    }

    // Validate status transitions
    const transitions = {
      pending: ['accepted', 'rejected'],
      accepted: ['completed'],
      rejected: [],
      completed: []
    };

    if (!transitions[hire.status]?.includes(status)) {
      return res.status(400).json({
        error: `Cannot transition from '${hire.status}' to '${status}'`
      });
    }

    execute('UPDATE hires SET status = ? WHERE id = ?', [status, id]);

    // Cascade project status
    if (status === 'completed') {
      execute('UPDATE projects SET status = ? WHERE id = ?', ['completed', hire.project_id]);
    } else if (status === 'rejected') {
      const otherHires = queryOne(
        `SELECT id FROM hires
         WHERE project_id = ? AND id != ? AND status IN ('pending', 'accepted')`,
        [hire.project_id, id]
      );
      if (!otherHires) {
        execute('UPDATE projects SET status = ? WHERE id = ?', ['open', hire.project_id]);
      }
    }

    const updatedHire = queryOne('SELECT * FROM hires WHERE id = ?', [id]);

    res.json({
      message: `Hire status updated to '${status}'`,
      hire: updatedHire
    });

  } catch (err) {
    console.error('[HIRES] Update error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/hire/:id
   ───────────────────────────────────────────── */
router.get('/:id', (req, res) => {
  try {
    const hire = queryOne('SELECT * FROM hires WHERE id = ?', [req.params.id]);
    if (!hire) {
      return res.status(404).json({ error: 'Hire not found' });
    }

    const project = queryOne('SELECT * FROM projects WHERE id = ?', [hire.project_id]);

    res.json({ hire, project });

  } catch (err) {
    console.error('[HIRES] Get error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/hire/user/:user_id
   Retrieve all hires involving this user (as worker or client)
   ───────────────────────────────────────────── */
router.get('/user/:user_id', (req, res) => {
  try {
    const { user_id } = req.params;

    // Get hires where user is the worker
    const asWorker = queryAll(
      `SELECT h.*, p.skill_required, p.description, p.client_id
       FROM hires h
       JOIN projects p ON h.project_id = p.id
       WHERE h.worker_id = ?
       ORDER BY h.created_at DESC`,
      [user_id]
    );

    // Get hires where user is the client
    const asClient = queryAll(
      `SELECT h.*, p.skill_required, p.description, p.worker_id
       FROM hires h
       JOIN projects p ON h.project_id = p.id
       WHERE p.client_id = ?
       ORDER BY h.created_at DESC`,
      [user_id]
    );

    res.json({ user_id, count: asWorker.length + asClient.length, asWorker, asClient });
  } catch (err) {
    console.error('[HIRES] Get by user error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
