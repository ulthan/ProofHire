/* =============================================
   COMPLAINTS ROUTES — User Complaints
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryAll, queryOne, execute } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/complaints
   Body: { reporter_id, target_id, description }
   ───────────────────────────────────────────── */
router.post('/', (req, res) => {
  try {
    const { reporter_id, target_id, description } = req.body;

    if (!reporter_id || !target_id || !description) {
      return res.status(400).json({ error: 'reporter_id, target_id, and description are required' });
    }

    if (description.trim().length < 10) {
      return res.status(400).json({ error: 'Description must be at least 10 characters' });
    }

    // Validate users exist
    const reporter = queryOne('SELECT id FROM users WHERE id = ?', [reporter_id]);
    if (!reporter) {
      return res.status(404).json({ error: 'Reporter user not found' });
    }

    const target = queryOne('SELECT id FROM users WHERE id = ?', [target_id]);
    if (!target) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    if (reporter_id === target_id) {
      return res.status(400).json({ error: 'Cannot file a complaint against yourself' });
    }

    const complaintId = uuidv4();
    execute(
      'INSERT INTO complaints (id, reporter_id, target_id, description) VALUES (?, ?, ?, ?)',
      [complaintId, reporter_id, target_id, description.trim()]
    );

    res.status(201).json({
      message: 'Complaint filed successfully',
      complaint_id: complaintId
    });

  } catch (err) {
    console.error('[COMPLAINTS] Create error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/complaints/:user_id
   Get complaints filed by a user
   ───────────────────────────────────────────── */
router.get('/:user_id', (req, res) => {
  try {
    const complaints = queryAll(
      `SELECT c.*, u.masked_username AS target_username
       FROM complaints c
       LEFT JOIN users u ON c.target_id = u.id
       WHERE c.reporter_id = ?
       ORDER BY c.timestamp DESC`,
      [req.params.user_id]
    );

    res.json({ count: complaints.length, complaints });

  } catch (err) {
    console.error('[COMPLAINTS] Fetch error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
