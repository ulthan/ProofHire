/* =============================================
   PROJECTS ROUTES — Client Project Management
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryAll, queryOne, execute } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/projects
   Body: { client_id, skill_required, description }
   ───────────────────────────────────────────── */
router.post('/', (req, res) => {
  try {
    const { client_id, skill_required, description } = req.body;

    if (!client_id) {
      return res.status(400).json({ error: 'client_id is required' });
    }
    if (!skill_required) {
      return res.status(400).json({ error: 'skill_required is required' });
    }
    if (!description || description.trim().length < 10) {
      return res.status(400).json({ error: 'description is required (min 10 characters)' });
    }

    const client = queryOne('SELECT id FROM users WHERE id = ?', [client_id]);
    if (!client) {
      return res.status(404).json({ error: 'Client user not found' });
    }

    const projectId = uuidv4();
    execute(
      'INSERT INTO projects (id, client_id, skill_required, description) VALUES (?, ?, ?, ?)',
      [projectId, client_id, skill_required.toLowerCase().trim(), description.trim()]
    );

    const project = queryOne('SELECT * FROM projects WHERE id = ?', [projectId]);

    res.status(201).json({
      message: 'Project created successfully',
      project
    });

  } catch (err) {
    console.error('[PROJECTS] Create error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/projects
   Query: ?skill=tag, ?status=open, ?limit=N, ?offset=N
   ───────────────────────────────────────────── */
router.get('/', (req, res) => {
  try {
    const { skill, status = 'open', limit = 20, offset = 0 } = req.query;
    const limitNum = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
    const offsetNum = Math.max(parseInt(offset) || 0, 0);

    let projects, total;

    if (skill) {
      const searchTerm = `%${skill.toLowerCase().trim()}%`;
      projects = queryAll(
        `SELECT * FROM projects WHERE skill_required LIKE ? AND status = ?
         ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        [searchTerm, status, limitNum, offsetNum]
      );
      total = queryOne(
        'SELECT COUNT(*) AS count FROM projects WHERE skill_required LIKE ? AND status = ?',
        [searchTerm, status]
      );
    } else {
      projects = queryAll(
        `SELECT * FROM projects WHERE status = ?
         ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        [status, limitNum, offsetNum]
      );
      total = queryOne(
        'SELECT COUNT(*) AS count FROM projects WHERE status = ?',
        [status]
      );
    }

    res.json({
      total: total ? total.count : 0,
      limit: limitNum,
      offset: offsetNum,
      projects
    });

  } catch (err) {
    console.error('[PROJECTS] List error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/projects/:id
   ───────────────────────────────────────────── */
router.get('/:id', (req, res) => {
  try {
    const project = queryOne('SELECT * FROM projects WHERE id = ?', [req.params.id]);
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const hires = queryAll(
      `SELECT id, worker_id, status, created_at FROM hires
       WHERE project_id = ? ORDER BY created_at DESC`,
      [req.params.id]
    );

    res.json({ project, hires });

  } catch (err) {
    console.error('[PROJECTS] Get error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
