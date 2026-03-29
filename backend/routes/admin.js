/* =============================================
   ADMIN ROUTES — Full Moderation Endpoints
   ============================================= */

const { Router } = require('express');
const nodemailer = require('nodemailer');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { queryAll, queryOne, execute } = require('../database');

const router = Router();
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'admin-demo-key';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@proofhire.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// Email transporter
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// Middleware: require admin key
function requireAdmin(req, res, next) {
  const key = req.headers['x-admin-key'] || req.body.admin_key || req.query.admin_key;
  if (key !== ADMIN_SECRET) {
    return res.status(403).json({ error: 'Admin authorization required' });
  }
  next();
}

// Helper: log admin action
function logAudit(adminId, action, targetType, targetId, details) {
  try {
    execute(
      'INSERT INTO admin_audit_log (id, admin_id, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), adminId, action, targetType || null, targetId || null, details || null]
    );
  } catch (err) {
    console.error('[AUDIT] Log error:', err.message);
  }
}

/* ─────────────────────────────────────────────
   POST /api/admin/login
   ───────────────────────────────────────────── */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Check hardcoded admin credentials (env-based)
    if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
      let user = queryOne('SELECT id, email, role, name, masked_username, status, created_at FROM users WHERE email = ?', [email]);
      if (!user) {
        user = { id: 'admin-0000', email: ADMIN_EMAIL, role: 'admin', name: 'Admin', masked_username: 'Admin#0000', status: 'approved' };
      }
      logAudit(user.id, 'admin_login', 'user', user.id, 'Admin logged in');
      return res.json({ message: 'Admin logged in', user });
    }

    // Check database admin users
    const user = queryOne('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(401).json({ error: 'Invalid admin credentials' });
    }
    if (user.role !== 'admin') {
      return res.status(403).json({ error: 'This account does not have admin privileges.' });
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ error: 'Invalid admin credentials' });
    }

    const { password_hash, personal_data_json, face_hash, ...userPublic } = user;
    logAudit(user.id, 'admin_login', 'user', user.id, 'Admin logged in');
    res.json({ message: 'Admin logged in', user: userPublic });

  } catch (err) {
    console.error('[ADMIN] Login error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/users — Full user data
   ───────────────────────────────────────────── */
router.get('/users', requireAdmin, (req, res) => {
  try {
    const { status } = req.query;
    let users;
    if (status) {
      users = queryAll(
        `SELECT id, email, role, name, company, photo_url, face_hash, masked_username, personal_data_json, status, created_at
         FROM users WHERE status = ? ORDER BY created_at DESC`,
        [status]
      );
    } else {
      users = queryAll(
        `SELECT id, email, role, name, company, photo_url, face_hash, masked_username, personal_data_json, status, created_at
         FROM users ORDER BY created_at DESC`
      );
    }

    // Parse personal_data_json for each user
    const enrichedUsers = users.map(u => ({
      ...u,
      personal_data: u.personal_data_json ? JSON.parse(u.personal_data_json) : null
    }));

    res.json({ total: enrichedUsers.length, users: enrichedUsers });
  } catch (err) {
    console.error('[ADMIN] Get users error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/proofs
   ───────────────────────────────────────────── */
router.get('/proofs', requireAdmin, (req, res) => {
  try {
    const proofs = queryAll(`
      SELECT p.id, p.user_id, p.skill_tag, p.file_url, p.verification_status, p.created_at,
             u.role, u.masked_username
      FROM proofs p
      JOIN users u ON p.user_id = u.id
      ORDER BY p.created_at DESC
    `);
    res.json({ total: proofs.length, proofs });
  } catch (err) {
    console.error('[ADMIN] Get proofs error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/projects
   ───────────────────────────────────────────── */
router.get('/projects', requireAdmin, (req, res) => {
  try {
    const projects = queryAll(`
      SELECT p.id, p.client_id, p.skill_required, p.description, p.status, p.created_at,
             u.name, u.company, u.masked_username
      FROM projects p
      JOIN users u ON p.client_id = u.id
      ORDER BY p.created_at DESC
    `);
    res.json({ total: projects.length, projects });
  } catch (err) {
    console.error('[ADMIN] Get projects error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/approve
   Body: { user_id }
   Approve pending user & assign masked username
   ───────────────────────────────────────────── */
router.post('/approve', requireAdmin, (req, res) => {
  try {
    const { user_id, admin_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }

    const user = queryOne('SELECT id, role, status, email FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.status !== 'pending') {
      return res.status(400).json({ error: `User is not pending (current status: ${user.status})` });
    }

    // [MOD] Coding challenge is now optional. The admin decides approval.
    // No strict check for challenge existence here.
    
    // Generate masked username ONLY for seekers
    let maskedUsername = null;
    if (user.role === 'seeker') {
      const prefix = 'Seeker';
      const existingCount = queryOne(
        'SELECT COUNT(*) AS count FROM users WHERE role = "seeker" AND masked_username IS NOT NULL'
      );
      const nextNum = (existingCount ? existingCount.count : 0) + 1;
      maskedUsername = `${prefix}#${String(nextNum).padStart(4, '0')}`;
    }

    execute(
      "UPDATE users SET status = 'approved', masked_username = ? WHERE id = ?",
      [maskedUsername, user_id]
    );

    try {
      logAudit(admin_id || 'admin-0000', 'approve_user', 'user', user_id, `Approved and assigned ${maskedUsername}`);
    } catch (auditErr) { console.warn('[ADMIN] Audit log failed:', auditErr.message); }

    res.json({
      message: 'User approved successfully',
      user_id,
      masked_username: maskedUsername,
      status: 'approved'
    });

  } catch (err) {
    console.error('[ADMIN] Approve error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/reject
   Body: { user_id, reason? }
   ───────────────────────────────────────────── */
router.post('/reject', requireAdmin, (req, res) => {
  try {
    const { user_id, reason, admin_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }

    const user = queryOne('SELECT id, status FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    execute("UPDATE users SET status = 'rejected' WHERE id = ?", [user_id]);

    logAudit(admin_id || 'admin-0000', 'reject_user', 'user', user_id, reason || 'No reason provided');

    res.json({ message: 'User rejected', user_id, status: 'rejected' });

  } catch (err) {
    console.error('[ADMIN] Reject error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/ban
   Body: { user_id, action: 'ban' | 'unban' }
   ───────────────────────────────────────────── */
router.post('/ban', requireAdmin, (req, res) => {
  try {
    const { user_id, action = 'ban', admin_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ error: 'user_id is required' });
    }
    if (!['ban', 'unban'].includes(action)) {
      return res.status(400).json({ error: 'action must be ban or unban' });
    }

    const user = queryOne('SELECT id, role, status FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Cannot ban admin accounts' });
    }

    const newStatus = action === 'ban' ? 'banned' : 'approved';
    execute('UPDATE users SET status = ? WHERE id = ?', [newStatus, user_id]);

    logAudit(admin_id || 'admin-0000', action === 'ban' ? 'ban_user' : 'unban_user', 'user', user_id, null);

    res.json({
      message: `User ${action === 'ban' ? 'banned' : 'unbanned'} successfully`,
      user_id,
      status: newStatus
    });

  } catch (err) {
    console.error('[ADMIN] Ban error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/verify
   Body: { proof_id, status }
   ───────────────────────────────────────────── */
router.post('/verify', requireAdmin, (req, res) => {
  try {
    const { proof_id, status, admin_id } = req.body;

    if (!proof_id) {
      return res.status(400).json({ error: 'proof_id is required' });
    }
    if (!status || !['pending', 'verified', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'status must be pending, verified, or rejected' });
    }

    const proof = queryOne('SELECT id FROM proofs WHERE id = ?', [proof_id]);
    if (!proof) {
      return res.status(404).json({ error: 'Proof not found' });
    }

    execute('UPDATE proofs SET verification_status = ? WHERE id = ?', [status, proof_id]);
    logAudit(admin_id || 'admin-0000', 'verify_proof', 'proof', proof_id, `Set to ${status}`);

    res.json({ message: `Proof ${status} successfully`, proof_id, verification_status: status });

  } catch (err) {
    console.error('[ADMIN] Verify error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/flag
   ───────────────────────────────────────────── */
router.post('/flag', requireAdmin, (req, res) => {
  try {
    const { type, id, action = 'flag', admin_id } = req.body;

    if (!type || !['proof', 'project'].includes(type)) {
      return res.status(400).json({ error: 'Type must be proof or project' });
    }
    if (!id) {
      return res.status(400).json({ error: 'id is required' });
    }

    if (action === 'remove') {
      if (type === 'proof') {
        execute('DELETE FROM proofs WHERE id = ?', [id]);
        logAudit(admin_id || 'admin-0000', 'remove_proof', 'proof', id, null);
        return res.json({ message: 'Proof removed' });
      } else {
        execute('DELETE FROM projects WHERE id = ?', [id]);
        logAudit(admin_id || 'admin-0000', 'remove_project', 'project', id, null);
        return res.json({ message: 'Project removed' });
      }
    }

    if (action === 'flag') {
      if (type === 'proof') {
        execute("UPDATE proofs SET verification_status = 'rejected' WHERE id = ?", [id]);
        logAudit(admin_id || 'admin-0000', 'flag_proof', 'proof', id, null);
        return res.json({ message: 'Proof flagged' });
      } else {
        execute("UPDATE projects SET status = 'flagged' WHERE id = ?", [id]);
        logAudit(admin_id || 'admin-0000', 'flag_project', 'project', id, null);
        return res.json({ message: 'Project flagged' });
      }
    }

    res.status(400).json({ error: 'Invalid action' });
  } catch (err) {
    console.error('[ADMIN] Flag error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/email
   ───────────────────────────────────────────── */
router.post('/email', requireAdmin, async (req, res) => {
  try {
    const { user_id, subject, message, admin_id } = req.body;

    if (!user_id || !subject || !message) {
      return res.status(400).json({ error: 'user_id, subject, and message are required' });
    }

    const user = queryOne('SELECT email FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: user.email,
      subject,
      text: message
    });

    logAudit(admin_id || 'admin-0000', 'send_email', 'user', user_id, `Subject: ${subject}`);

    res.json({ message: 'Email sent successfully' });

  } catch (err) {
    console.error('[ADMIN] Email error:', err.message);
    res.status(500).json({ error: 'Failed to send email' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/complaints
   ───────────────────────────────────────────── */
router.get('/complaints', requireAdmin, (req, res) => {
  try {
    const complaints = queryAll(`
      SELECT c.*,
             r.email AS reporter_email, r.masked_username AS reporter_username,
             t.email AS target_email, t.masked_username AS target_username
      FROM complaints c
      LEFT JOIN users r ON c.reporter_id = r.id
      LEFT JOIN users t ON c.target_id = t.id
      ORDER BY c.timestamp DESC
    `);
    res.json({ total: complaints.length, complaints });
  } catch (err) {
    console.error('[ADMIN] Get complaints error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/admin/complaints/:id/resolve
   Body: { status: 'resolved' | 'dismissed' }
   ───────────────────────────────────────────── */
router.post('/complaints/:id/resolve', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { status, admin_id } = req.body;

    if (!status || !['resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'status must be resolved or dismissed' });
    }

    const complaint = queryOne('SELECT id FROM complaints WHERE id = ?', [id]);
    if (!complaint) {
      return res.status(404).json({ error: 'Complaint not found' });
    }

    execute('UPDATE complaints SET status = ? WHERE id = ?', [status, id]);
    logAudit(admin_id || 'admin-0000', 'resolve_complaint', 'complaint', id, `Set to ${status}`);

    res.json({ message: `Complaint ${status}`, complaint_id: id });

  } catch (err) {
    console.error('[ADMIN] Resolve complaint error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/challenges
   View all coding challenges
   ───────────────────────────────────────────── */
router.get('/challenges', requireAdmin, (req, res) => {
  try {
    const challenges = queryAll(`
      SELECT c.*, u.email, u.masked_username
      FROM coding_challenges c
      LEFT JOIN users u ON c.seeker_id = u.id
      ORDER BY c.timestamp DESC
    `);
    res.json({ total: challenges.length, challenges });
  } catch (err) {
    console.error('[ADMIN] Get challenges error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/admin/audit
   View admin action history
   ───────────────────────────────────────────── */
router.get('/audit', requireAdmin, (req, res) => {
  try {
    const logs = queryAll(`
      SELECT a.*, u.email AS admin_email
      FROM admin_audit_log a
      LEFT JOIN users u ON a.admin_id = u.id
      ORDER BY a.timestamp DESC
      LIMIT 200
    `);
    res.json({ total: logs.length, logs });
  } catch (err) {
    console.error('[ADMIN] Get audit error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   DELETE /api/admin/users/:id
   Permanently remove user from system
   ───────────────────────────────────────────── */
router.delete('/users/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { admin_id } = req.query;

    if (!id) return res.status(400).json({ error: 'id is required' });

    const user = queryOne('SELECT id, email, role FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Cannot delete admin accounts' });
    }

    execute('DELETE FROM users WHERE id = ?', [id]);
    logAudit(admin_id || 'admin-0000', 'delete_user', 'user', id, `Deleted user ${user.email}`);

    res.json({ message: 'User permanently deleted', user_id: id });
  } catch (err) {
    console.error('[ADMIN] Delete user error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
