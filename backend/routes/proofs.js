/* =============================================
   PROOFS ROUTES — Upload & Retrieve Skill Proofs
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryAll, queryOne, execute } = require('../database');
const upload = require('../middleware/upload');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/proofs
   Body (multipart): { user_id, skill_tag, file? }
   Body (json):      { user_id, skill_tag, text_content }
   ───────────────────────────────────────────── */
router.post('/', upload.single('file'), (req, res) => {
  try {
    const { user_id, skill_tag, text_content } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }
    if (!skill_tag) {
      return res.status(400).json({ error: 'skill_tag is required' });
    }

    const user = queryOne('SELECT id FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!req.file && !text_content) {
      return res.status(400).json({ error: 'Either a file or text_content is required' });
    }

    const proofId = uuidv4();
    let fileUrl = null;

    if (req.file) {
      fileUrl = `/uploads/${req.file.filename}`;
    } else if (text_content) {
      // For text proofs, store as the file_url field with a text: prefix
      fileUrl = `text:${text_content}`;
    }

    execute(
      'INSERT INTO proofs (id, user_id, skill_tag, file_url) VALUES (?, ?, ?, ?)',
      [proofId, user_id, skill_tag.toLowerCase().trim(), fileUrl]
    );

    const proof = queryOne('SELECT * FROM proofs WHERE id = ?', [proofId]);

    res.status(201).json({
      message: 'Proof uploaded successfully',
      proof
    });

  } catch (err) {
    console.error('[PROOFS] Upload error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/proofs/:user_id
   Query: ?skill=tag (optional filter)
   ───────────────────────────────────────────── */
router.get('/:user_id', (req, res) => {
  try {
    const { user_id } = req.params;
    const { skill } = req.query;

    const user = queryOne('SELECT id FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let proofs;
    if (skill) {
      proofs = queryAll(
        `SELECT id, user_id, skill_tag, file_url, created_at
         FROM proofs WHERE user_id = ? AND skill_tag LIKE ?
         ORDER BY created_at DESC`,
        [user_id, `%${skill.toLowerCase().trim()}%`]
      );
    } else {
      proofs = queryAll(
        `SELECT id, user_id, skill_tag, file_url, created_at
         FROM proofs WHERE user_id = ?
         ORDER BY created_at DESC`,
        [user_id]
      );
    }

    res.json({ user_id, count: proofs.length, proofs });

  } catch (err) {
    console.error('[PROOFS] Fetch error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   DELETE /api/proofs/:proof_id
   Body: { user_id }
   ───────────────────────────────────────────── */
router.delete('/:proof_id', (req, res) => {
  try {
    const { proof_id } = req.params;
    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }

    const result = execute('DELETE FROM proofs WHERE id = ? AND user_id = ?', [proof_id, user_id]);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Proof not found or unauthorized' });
    }

    res.json({ message: 'Proof deleted successfully' });

  } catch (err) {
    console.error('[PROOFS] Delete error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
