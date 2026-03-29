/* =============================================
   CHAT ROUTES — Real-time Messaging
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryAll, execute } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/chat
   Body: { seeker_id, provider_id, message }
   ───────────────────────────────────────────── */
router.post('/', (req, res) => {
  try {
    const { seeker_id, provider_id, message } = req.body;

    if (!seeker_id || !provider_id || !message) {
      return res.status(400).json({ error: 'seeker_id, provider_id, and message are required' });
    }

    if (!message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty' });
    }

    // Validate users exist and have correct roles
    const seeker = queryAll('SELECT role FROM users WHERE id = ? AND role = ?', [seeker_id, 'seeker']);
    const provider = queryAll('SELECT role FROM users WHERE id = ? AND role = ?', [provider_id, 'provider']);

    if (!seeker.length || !provider.length) {
      return res.status(404).json({ error: 'Invalid seeker or provider ID' });
    }

    const chatId = uuidv4();
    execute(
      'INSERT INTO chats (id, seeker_id, provider_id, message) VALUES (?, ?, ?, ?)',
      [chatId, seeker_id, provider_id, message.trim()]
    );

    const chat = queryAll('SELECT * FROM chats WHERE id = ?', [chatId])[0];

    res.status(201).json({
      message: 'Message sent',
      chat
    });

  } catch (err) {
    console.error('[CHAT] Send error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/chat/:seeker_id/:provider_id
   ───────────────────────────────────────────── */
router.get('/:seeker_id/:provider_id', (req, res) => {
  try {
    const { seeker_id, provider_id } = req.params;

    const chats = queryAll(
      `SELECT id, seeker_id, provider_id, message, timestamp
       FROM chats
       WHERE (seeker_id = ? AND provider_id = ?) OR (seeker_id = ? AND provider_id = ?)
       ORDER BY timestamp ASC`,
      [seeker_id, provider_id, provider_id, seeker_id]
    );

    res.json({
      seeker_id,
      provider_id,
      count: chats.length,
      chats
    });

  } catch (err) {
    console.error('[CHAT] Fetch error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/chat/inbox/:user_id
   Retrieve unique conversations for the user
   ───────────────────────────────────────────── */
router.get('/inbox/:user_id', (req, res) => {
  try {
    const { user_id } = req.params;

    // Subquery: Get all unique pairs of (seeker_id, provider_id) involved with user_id
    // This finds everyone the user has a conversation with.
    const conversations = queryAll(
      `SELECT DISTINCT
         CASE WHEN seeker_id = ? THEN provider_id ELSE seeker_id END as other_user_id,
         seeker_id, provider_id
       FROM chats
       WHERE seeker_id = ? OR provider_id = ?`,
      [user_id, user_id, user_id]
    );

    const inbox = conversations.map(c => {
      // Get the absolute latest message for this pair
      const latest = queryAll(
        `SELECT message, timestamp, seeker_id as sender_id
         FROM chats
         WHERE (seeker_id = ? AND provider_id = ?) OR (seeker_id = ? AND provider_id = ?)
         ORDER BY timestamp DESC LIMIT 1`,
        [c.seeker_id, c.provider_id, c.provider_id, c.seeker_id]
      )[0];

      // Get other user's identity
      const other = queryAll(
        'SELECT id, role, masked_username, name, photo_url FROM users WHERE id = ?',
        [c.other_user_id]
      )[0] || { id: c.other_user_id, masked_username: 'Anonymous User' };

      return {
        other_user: {
          id: other.id,
          role: other.role,
          masked_username: other.masked_username || other.name || 'Anonymous User',
          photo_url: other.photo_url
        },
        latest_message: latest.message,
        timestamp: latest.timestamp,
        unread: false // Placeholder for future enhancement
      };
    });

    // Sort by most recent message
    inbox.sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.json({ user_id, count: inbox.length, inbox });
  } catch (err) {
    console.error('[CHAT] Inbox error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;