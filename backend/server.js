/* =============================================
   PROOFHIRE API — Express Server + Socket.IO
   ============================================= */

const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const { initDatabase, queryOne, execute } = require('./database');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ['http://localhost:8080', 'http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500'],
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3001;

// ==================
// MIDDLEWARE
// ==================

app.use(cors({
  origin: ['http://localhost:8080', 'http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500'],
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'x-admin-key']
}));

app.use(express.json({ limit: '10mb' })); // Increased for base64 photos
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/bills', express.static(path.join(__dirname, 'bills')));

// Request logger
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const statusColor = res.statusCode < 400 ? '\x1b[32m' : '\x1b[31m';
    console.log(
      `  ${statusColor}${req.method}\x1b[0m ${req.originalUrl} → ${statusColor}${res.statusCode}\x1b[0m (${duration}ms)`
    );
  });
  next();
});

// ==================
// ROUTES
// ==================

app.use('/api', require('./routes/auth'));
app.use('/api/proofs', require('./routes/proofs'));
app.use('/api/seekers', require('./routes/seekers'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/payment', require('./routes/payment'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/hire', require('./routes/hires'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/challenge', require('./routes/challenges'));
app.use('/api/complaints', require('./routes/complaints'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'ProofHire API',
    version: '2.0.0',
    uptime: `${Math.floor(process.uptime())}s`
  });
});

// ==================
// ERROR HANDLING
// ==================

app.use((err, req, res, next) => {
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'File size exceeds 10 MB limit' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  if (err.message && err.message.includes('File extension')) {
    return res.status(400).json({ error: err.message });
  }

  console.error('[SERVER] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    message: `${req.method} ${req.originalUrl} does not exist`,
    available_endpoints: [
      'POST   /api/register',
      'POST   /api/login',
      'POST   /api/logout',
      'GET    /api/user/:id',
      'POST   /api/proofs',
      'GET    /api/proofs/:user_id',
      'DELETE /api/proofs/:proof_id',
      'GET    /api/seekers?skill=tag',
      'GET    /api/seekers/ranked',
      'GET    /api/seekers/:seeker_id',
      'POST   /api/chat',
      'GET    /api/chat/:seeker_id/:provider_id',
      'POST   /api/payment',
      'GET    /api/payment/:hire_id',
      'GET    /api/projects',
      'GET    /api/projects/:id',
      'POST   /api/projects',
      'POST   /api/hire',
      'PATCH  /api/hire/:id',
      'GET    /api/hire/:id',
      'POST   /api/challenge',
      'POST   /api/challenge/submit',
      'POST   /api/complaints',
      'GET    /api/complaints/:user_id',
      'GET    /api/admin/users',
      'GET    /api/admin/proofs',
      'GET    /api/admin/projects',
      'GET    /api/admin/complaints',
      'GET    /api/admin/challenges',
      'GET    /api/admin/audit',
      'POST   /api/admin/approve',
      'POST   /api/admin/reject',
      'POST   /api/admin/ban',
      'DELETE /api/admin/users/:id',
      'POST   /api/admin/verify',
      'POST   /api/admin/flag',
      'POST   /api/admin/email',
      'GET    /api/health'
    ]
  });
});

// ==================
// SOCKET.IO CHAT
// ==================

io.on('connection', (socket) => {
  console.log(`[SOCKET] User connected: ${socket.id}`);

  socket.on('join-chat', (data) => {
    const { seeker_id, provider_id, user_role } = data;
    const room = [seeker_id, provider_id].sort().join('_');
    socket.join(room);
    socket.room = room;
    socket.user_id = user_role === 'seeker' ? seeker_id : provider_id;
    console.log(`[SOCKET] ${socket.id} joined room: ${room}`);
  });

  socket.on('send-message', (data) => {
    const { seeker_id, provider_id, message, sender_id } = data;
    const room = [seeker_id, provider_id].sort().join('_');

    try {
      const { v4: uuidv4 } = require('uuid');
      const msgId = uuidv4();
      execute(
        'INSERT INTO chats (id, seeker_id, provider_id, message, timestamp) VALUES (?, ?, ?, ?, ?)',
        [msgId, seeker_id, provider_id, message, new Date().toISOString()]
      );
    } catch (err) {
      console.error('[CHAT] Error saving message:', err.message);
    }

    io.to(room).emit('new-message', {
      sender_id,
      sender_role: seeker_id === sender_id ? 'seeker' : 'provider',
      message,
      timestamp: new Date().toISOString()
    });
  });

  socket.on('disconnect', () => {
    console.log(`[SOCKET] User disconnected: ${socket.id}`);
  });
});

// ==================
// START SERVER
// ==================

async function start() {
  try {
    await initDatabase();

    server.listen(PORT, () => {
      console.log('');
      console.log('  \x1b[33m⚡ ProofHire API Server v2.0\x1b[0m');
      console.log('  ────────────────────────────');
      console.log(`  🌐 Running on \x1b[36mhttp://localhost:${PORT}\x1b[0m`);
      console.log(`  💬 Socket.IO enabled`);
      console.log(`  📂 Uploads at  http://localhost:${PORT}/uploads`);
      console.log(`  💾 Database at ./data/proofhire.db`);
      console.log('');
      console.log('  New Features:');
      console.log('    🔒 Face verification on signup');
      console.log('    🧪 Coding challenges for seekers');
      console.log('    ✅ Admin approval workflow');
      console.log('    📋 Complaints system');
      console.log('    📝 Admin audit log');
      console.log('');
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();

module.exports = app;
