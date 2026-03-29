/* =============================================
   AUTH ROUTES — Registration, Login, Logout
   ============================================= */

const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');
const { queryOne, execute } = require('../database');

const router = Router();

const VALID_ROLES = ['seeker', 'provider'];

// Ensure face photos directory exists
const FACES_DIR = path.join(__dirname, '..', 'uploads', 'faces');
if (!fs.existsSync(FACES_DIR)) {
  fs.mkdirSync(FACES_DIR, { recursive: true });
}

/* ─────────────────────────────────────────────
   POST /api/register
   Body: {
     email, password, role,
     personal_data: { full_name, phone?, address? },
     company? (for providers),
     photo_base64, face_hash
   }
   ───────────────────────────────────────────── */
router.post('/register', async (req, res) => {
  try {
    const { email, password, role, personal_data, company, photo_base64, face_hash } = req.body;

    // Required fields
    if (!email || !password || !role) {
      return res.status(400).json({ error: 'email, password, and role are required' });
    }

    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid role. Must be seeker or provider' });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    // Password strength
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // Check email uniqueness
    const existing = queryOne('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    // Validate personal data
    if (!personal_data || !personal_data.full_name) {
      return res.status(400).json({ error: 'personal_data with full_name is required' });
    }

    // Validate photo and face hash
    if (!photo_base64 || !face_hash) {
      return res.status(400).json({ error: 'Photo capture and face verification are required' });
    }

    // Check face hash uniqueness (prevent duplicate faces)
    const existingFace = queryOne('SELECT id FROM users WHERE face_hash = ?', [face_hash]);
    if (existingFace) {
      return res.status(409).json({ error: 'A face matching this photo is already registered. Duplicate accounts are not allowed.' });
    }

    // Save face photo to disk
    let photoUrl = null;
    try {
      const base64Data = photo_base64.replace(/^data:image\/\w+;base64,/, '');
      const photoFilename = `${uuidv4()}.jpg`;
      const photoPath = path.join(FACES_DIR, photoFilename);
      fs.writeFileSync(photoPath, Buffer.from(base64Data, 'base64'));
      photoUrl = `/uploads/faces/${photoFilename}`;
    } catch (photoErr) {
      console.error('[AUTH] Photo save error:', photoErr.message);
      return res.status(400).json({ error: 'Failed to process photo' });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    const userId = uuidv4();
    const personalDataJson = JSON.stringify(personal_data);
    
    // Generate unique masked_username for Seekers (e.g., Seeker#a1b2c3)
    let maskedUsername = null;
    if (role === 'seeker') {
      maskedUsername = `Seeker#${userId.substring(0, 6)}`;
    } else if (role === 'provider') {
      maskedUsername = `Provider#${userId.substring(0, 6)}`;
    }

    execute(
      `INSERT INTO users (id, email, password_hash, role, name, company, photo_url, face_hash, masked_username, personal_data_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [userId, email, passwordHash, role, personal_data.full_name, company || null, photoUrl, face_hash, maskedUsername, personalDataJson]
    );

    const user = queryOne(
      'SELECT id, email, role, status, created_at FROM users WHERE id = ?',
      [userId]
    );

    // Seekers must complete a coding challenge before admin review
    const requiresChallenge = role === 'seeker';

    res.status(201).json({
      message: 'Account created. Pending admin approval.',
      user,
      requires_challenge: requiresChallenge
    });

  } catch (err) {
    console.error('[AUTH] Register error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/login
   Body: { email, password }
   ───────────────────────────────────────────── */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const user = queryOne('SELECT * FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(404).json({ error: 'Account not found' });
    }

    // Admin accounts must use admin login
    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Admin accounts must use the Admin Login portal' });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid password' });
    }

    // Check account status
    if (user.status === 'pending') {
      return res.status(403).json({ error: 'Your account is pending admin approval. Please wait for verification.' });
    }
    if (user.status === 'rejected') {
      return res.status(403).json({ error: 'Your account has been rejected. Contact support for assistance.' });
    }
    if (user.status === 'banned') {
      return res.status(403).json({ error: 'Your account has been banned. Contact support for assistance.' });
    }

    // Return user without sensitive data
    const { password_hash, personal_data_json, face_hash, ...userPublic } = user;
    res.json({ message: 'Logged in successfully', user: userPublic });

  } catch (err) {
    console.error('[AUTH] Login error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/logout
   ───────────────────────────────────────────── */
router.post('/logout', (req, res) => {
  // Stateless — client clears session. In future, JWT blacklist can be added.
  res.json({ message: 'Logged out successfully' });
});

/* ─────────────────────────────────────────────
   GET /api/user/:id
   ───────────────────────────────────────────── */
router.get('/user/:id', (req, res) => {
  try {
    const user = queryOne(
      'SELECT id, email, role, masked_username, status, created_at FROM users WHERE id = ?',
      [req.params.id]
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user });
  } catch (err) {
    console.error('[AUTH] Get user error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
