/* =============================================
   PROOFHIRE — APP LOGIC v2.0
   ============================================= */

const API_ROOT = 'http://localhost:3001/api';
let CURRENT_USER = null;
let currentChallengeId = null;

// ==================
// SOCKET.IO SETUP
// ==================
const socket = io('http://localhost:3001');
let currentChatRoom = null;

socket.on('connect', () => console.log('[CHAT] Connected'));
socket.on('new-message', (data) => {
  // Always update inbox if on dashboard
  if (currentScreen === 'dashboard') renderInbox();
  // Append to active chat if open
  if (currentChatRoom) appendChatMessage(data);
});
socket.on('disconnect', () => console.log('[CHAT] Disconnected'));

// ==================
// NAVIGATION
// ==================
let currentScreen = 'landing';

function navigateTo(screenName) {
  // Route Guards
  const protectedRoutes = ['dashboard', 'admin', 'challenge'];
  const guestRoutes = ['login', 'signup', 'admin-login'];
  
  if (!CURRENT_USER && protectedRoutes.includes(screenName)) {
    showToast('Please login to access this page', 'error');
    screenName = 'login';
  } else if (CURRENT_USER && CURRENT_USER.role !== 'admin' && screenName === 'admin') {
    showToast('Admin access required', 'error');
    screenName = 'dashboard';
  } else if (CURRENT_USER && CURRENT_USER.role === 'admin' && (screenName === 'search' || screenName === 'dashboard')) {
    // Admins only need the Admin Panel
    screenName = 'admin';
  } else if (CURRENT_USER && guestRoutes.includes(screenName)) {
    screenName = CURRENT_USER.role === 'seeker' ? 'dashboard' : 'search';
  }

  const activeScreen = document.querySelector('.screen.active');
  if (activeScreen && activeScreen.id !== `screen-${screenName}`) {
    activeScreen.classList.remove('visible');
    setTimeout(() => {
      activeScreen.classList.remove('active');
      showScreen(screenName);
    }, 300);
  } else {
    showScreen(screenName);
  }
}

function showScreen(screenName) {
  currentScreen = screenName;
  const screen = document.getElementById(`screen-${screenName}`);
  if (!screen) return;

  screen.classList.add('active');
  void screen.offsetWidth;
  requestAnimationFrame(() => screen.classList.add('visible'));

  document.querySelectorAll('.navbar__link').forEach(link => {
    link.classList.remove('active');
    if (link.dataset.target === screenName) link.classList.add('active');
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (screenName === 'dashboard') {
    renderProofs();
    renderInbox();
  }
  else if (screenName === 'search') renderProfiles([]);
  else if (screenName === 'leaderboard') renderLeaderboard();
  else if (screenName === 'admin') refreshAdminData();

  updateNavForUser();
}

function updateNavForUser() {
  const linkAdmin = document.getElementById('link-admin');
  const linkLogout = document.getElementById('link-logout');
  const loginLink = document.getElementById('link-login');
  const signupLink = document.getElementById('link-signup');
  const dashboardLink = document.getElementById('link-dashboard');
  const searchLink = document.getElementById('link-search');

  if (CURRENT_USER) {
    linkLogout.classList.remove('hidden');
    
    // Admin features
    if (CURRENT_USER.role === 'admin') {
      linkAdmin.classList.remove('hidden');
      searchLink?.classList.add('hidden'); // Admins don't need to find talent
      dashboardLink?.classList.add('hidden');
    } else {
      linkAdmin.classList.add('hidden');
      
      // Dashboard/Vault features (Both Seeker and Provider can now manage their vault)
      if (CURRENT_USER.role === 'seeker' || CURRENT_USER.role === 'provider') {
        dashboardLink?.classList.remove('hidden');
        if (CURRENT_USER.role === 'seeker') {
          searchLink?.classList.add('hidden'); // Seekers don't need to find talent
        } else {
          searchLink?.classList.remove('hidden'); // Providers can find talent
        }
      }
    }

    loginLink.classList.add('hidden');
    signupLink.classList.add('hidden');
  } else {
    linkLogout.classList.add('hidden');
    linkAdmin.classList.add('hidden');
    dashboardLink?.classList.add('hidden');
    searchLink?.classList.remove('hidden'); // Guests can browse talent
    loginLink.classList.remove('hidden');
    signupLink.classList.remove('hidden');
  }
}

function setCurrentUser(user) {
  CURRENT_USER = user;
  if (user) {
    localStorage.setItem('proofhire_user', JSON.stringify(user));
  } else {
    localStorage.removeItem('proofhire_user');
  }

  const greeting = document.querySelector('.dashboard__greeting span');
  const dashId = document.querySelector('.dashboard__id');
  
  if (user) {
    if (greeting) {
      // Unmask for Providers/Admins: Show company or name
      if (user.role !== 'seeker') {
        greeting.textContent = user.company || user.name || user.email;
      } else {
        greeting.textContent = user.masked_username || 'Anonymous Seeker';
      }
    }
    if (dashId) {
      if (user.role !== 'seeker') {
        dashId.textContent = `Role: ${user.role.toUpperCase()} · Verified Identity`;
      } else {
        dashId.textContent = `ID: ${user.masked_username || 'anon_7x92kf'} · Anonymous Identity`;
      }
    }
  }
  updateNavForUser();
}

// ==================
// WEBCAM & FACE CAPTURE
// ==================
let webcamStream = null;
let capturedPhotoBase64 = null;
let capturedFaceHash = null;

async function startCamera() {
  try {
    const video = document.getElementById('webcam-video');
    const overlay = document.getElementById('webcam-overlay');
    const instruction = document.getElementById('webcam-instruction');
    const preview = document.getElementById('webcam-preview');
    const btnCapture = document.getElementById('btn-capture-photo');
    const btnStart = document.getElementById('btn-start-camera');
    const status = document.getElementById('webcam-status');

    preview.style.display = 'none';
    video.style.display = 'block';

    webcamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
    video.srcObject = webcamStream;

    btnStart.style.display = 'none';
    btnCapture.style.display = 'inline-flex';
    instruction.textContent = 'Position your face in the oval and click Capture';
    status.textContent = '📷 Camera active — face detection ready';
    status.style.color = 'var(--green)';
  } catch (err) {
    document.getElementById('webcam-status').textContent = '❌ Camera access denied. Please allow camera permissions.';
    document.getElementById('webcam-status').style.color = 'var(--red)';
  }
}

function capturePhoto() {
  const video = document.getElementById('webcam-video');
  const canvas = document.getElementById('webcam-canvas');
  const preview = document.getElementById('webcam-preview');
  const btnCapture = document.getElementById('btn-capture-photo');
  const btnRetake = document.getElementById('btn-retake-photo');
  const status = document.getElementById('webcam-status');

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0);

  capturedPhotoBase64 = canvas.toDataURL('image/jpeg', 0.8);
  document.getElementById('signup-photo-base64').value = capturedPhotoBase64;

  // Generate face hash (SHA-256 of image data as a simple perceptual hash)
  generateFaceHash(ctx, canvas.width, canvas.height);

  preview.src = capturedPhotoBase64;
  preview.style.display = 'block';
  video.style.display = 'none';

  // Stop camera
  if (webcamStream) {
    webcamStream.getTracks().forEach(t => t.stop());
    webcamStream = null;
  }

  btnCapture.style.display = 'none';
  btnRetake.style.display = 'inline-flex';
  status.textContent = '✅ Photo captured! Face hash generated.';
  status.style.color = 'var(--green)';
}

function retakePhoto() {
  capturedPhotoBase64 = null;
  capturedFaceHash = null;
  document.getElementById('signup-photo-base64').value = '';
  document.getElementById('signup-face-hash').value = '';
  document.getElementById('webcam-preview').style.display = 'none';
  document.getElementById('btn-retake-photo').style.display = 'none';
  document.getElementById('webcam-status').textContent = '';
  startCamera();
}

async function generateFaceHash(ctx, width, height) {
  // Create a perceptual hash from the image data
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Downsample to 8x8 grayscale for perceptual hash
  const size = 8;
  const blockW = Math.floor(width / size);
  const blockH = Math.floor(height / size);
  const values = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0, count = 0;
      for (let by = 0; by < blockH; by++) {
        for (let bx = 0; bx < blockW; bx++) {
          const px = (y * blockH + by) * width + (x * blockW + bx);
          const idx = px * 4;
          if (idx < data.length - 2) {
            sum += data[idx] * 0.299 + data[idx+1] * 0.587 + data[idx+2] * 0.114;
            count++;
          }
        }
      }
      values.push(count > 0 ? sum / count : 0);
    }
  }

  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const bits = values.map(v => v > avg ? '1' : '0').join('');

  // Convert to hex hash
  let hash = '';
  for (let i = 0; i < bits.length; i += 4) {
    hash += parseInt(bits.substr(i, 4), 2).toString(16);
  }

  // Add timestamp salt for uniqueness
  const encoder = new TextEncoder();
  const hashData = await crypto.subtle.digest('SHA-256', encoder.encode(hash + Date.now()));
  const hashArray = Array.from(new Uint8Array(hashData));
  capturedFaceHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 32);

  document.getElementById('signup-face-hash').value = capturedFaceHash;
}

// ==================
// MESSAGING INBOX
// ==================
async function renderInbox() {
  const list = document.getElementById('inbox-list');
  if (!list || !CURRENT_USER) return;

  try {
    const res = await fetch(`${API_ROOT}/chat/inbox/${CURRENT_USER.id}`);
    const data = await res.json();
    const inbox = data.inbox || [];

    if (inbox.length === 0) {
      list.innerHTML = '<p style="padding: 20px; text-align: center; color: var(--text-muted);">No messages found. Start a chat from the search page!</p>';
      return;
    }

    list.innerHTML = inbox.map(item => {
      const other = item.other_user;
      const lastMsg = item.latest_message;
      const time = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const avatar = other.photo_url ? `<img src="http://localhost:3001${other.photo_url}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;" />` : (other.role === 'seeker' ? '🔒' : '💼');

      return `
        <div class="inbox-item" onclick="openChatModal('${other.id}')">
          <div class="inbox-item__avatar">${avatar}</div>
          <div class="inbox-item__info">
            <div class="inbox-item__name">
              ${other.masked_username}
              <span class="inbox-item__time">${time}</span>
            </div>
            <div class="inbox-item__snippet">${lastMsg}</div>
          </div>
        </div>
      `;
    }).join('');

  } catch (err) {
    console.error('Inbox render error:', err);
  }
}

// ==================
// HIRE REQUESTS
// ==================
let pendingHireId = null;

function openHireModal(seekerId) {
  if (!CURRENT_USER) { showToast('Login first', 'error'); return; }
  if (CURRENT_USER.role !== 'provider') { showToast('Only clients can hire', 'error'); return; }
  
  pendingHireId = seekerId;
  document.getElementById('project-title-input').value = '';
  document.getElementById('project-desc-input').value = '';
  document.getElementById('hire-recipient-name').textContent = `Talent#${seekerId.substring(0,4)}`;
  openModal('hire-modal');
}

async function confirmHire() {
  const title = document.getElementById('project-title-input').value.trim();
  const desc = document.getElementById('project-desc-input').value.trim();

  if (!title || !desc || desc.length < 10) {
    showToast('Please provide a project title and detailed description (at least 10 chars)', 'error');
    return;
  }

  try {
    const btn = document.getElementById('btn-confirm-hire');
    btn.disabled = true;
    btn.textContent = '⏳ Processing...';

    // Step 1: Create Project
    const projRes = await fetch(`${API_ROOT}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: CURRENT_USER.id,
        skill_required: title, // Using title as the main skill tag for project
        description: desc
      })
    });
    const projData = await projRes.json();
    if (!projRes.ok) { throw new Error(projData.error || 'Failed to create project'); }

    // Step 2: Create Hire Request
    const hireRes = await fetch(`${API_ROOT}/hire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: projData.project.id,
        worker_id: pendingHireId
      })
    });
    const hireData = await hireRes.json();
    if (!hireRes.ok) { throw new Error(hireData.error || 'Failed to raise hire request'); }

    showToast('Hire Request Raised! Refreshing dashboard...', 'success');
    closeModal('hire-modal');
    setTimeout(() => {
      navigateTo('dashboard');
      renderProofs();
    }, 1500);

  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    const btn = document.getElementById('btn-confirm-hire');
    btn.disabled = false;
    btn.textContent = '🚀 Confirm Hire';
  }
}

// ==================
// SECURE CHAT
// ==================
let activeChatPartnerId = null;

async function openChatModal(otherId) {
  if (!CURRENT_USER) { showToast('Login first', 'error'); return; }
  activeChatPartnerId = otherId;
  
  const seekerId = (CURRENT_USER.role === 'seeker') ? CURRENT_USER.id : otherId;
  const providerId = (CURRENT_USER.role === 'provider') ? CURRENT_USER.id : otherId;
  
  // Join Room
  const room = [seekerId, providerId].sort().join('_');
  currentChatRoom = room;
  socket.emit('join-chat', { seeker_id: seekerId, provider_id: providerId, user_role: CURRENT_USER.role });

  document.getElementById('chat-messages').innerHTML = '<div style="text-align:center; opacity:0.5; font-size:0.8rem; margin:10px 0;">⏳ Loading Secure History...</div>';
  openModal('chat-modal');

  try {
    const res = await fetch(`${API_ROOT}/chat/${seekerId}/${providerId}`);
    const data = await res.json();
    const messages = data.chats || [];
    
    document.getElementById('chat-messages').innerHTML = '';
    messages.forEach(m => appendChatMessage({
      sender_id: (m.seeker_id === seekerId) ? seekerId : providerId,
      message: m.message,
      timestamp: m.timestamp
    }));
  } catch (err) {
    console.warn('Chat history error:', err);
  }
}

function appendChatMessage(data) {
  const container = document.getElementById('chat-messages');
  if (!container) return;

  const isMe = data.sender_id === CURRENT_USER.id;
  const time = new Date(data.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const msgDiv = document.createElement('div');
  msgDiv.className = `chat-msg ${isMe ? 'chat-msg--me' : 'chat-msg--them'}`;
  msgDiv.innerHTML = `
    <div class="chat-msg__text">${data.message}</div>
    <span class="chat-msg__time">${time}</span>
  `;

  container.appendChild(msgDiv);
  container.scrollTop = container.scrollHeight;
}

async function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message || !activeChatPartnerId || !CURRENT_USER) return;

  const seekerId = (CURRENT_USER.role === 'seeker') ? CURRENT_USER.id : activeChatPartnerId;
  const providerId = (CURRENT_USER.role === 'provider') ? CURRENT_USER.id : activeChatPartnerId;

  socket.emit('send-message', {
    seeker_id: seekerId,
    provider_id: providerId,
    sender_id: CURRENT_USER.id,
    message: message
  });

  input.value = '';
}

// ==================
// SIGNUP
// ==================
async function handleSignup(event) {
  event.preventDefault();

  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value.trim();
  const role = document.getElementById('signup-role').value;
  const fullName = document.getElementById('signup-fullname').value.trim();
  const phone = document.getElementById('signup-phone')?.value.trim();
  const company = document.getElementById('signup-company')?.value.trim();
  const terms = document.getElementById('signup-terms').checked;

  if (!email || !password || !fullName) {
    showToast('Please fill in all required fields', 'error');
    return;
  }
  if (password.length < 6) {
    showToast('Password must be at least 6 characters', 'error');
    return;
  }
  if (!terms) {
    showToast('Please accept the terms', 'error');
    return;
  }
  if (!capturedPhotoBase64 || !capturedFaceHash) {
    showToast('Please capture your face photo first', 'error');
    return;
  }

  try {
    const res = await fetch(`${API_ROOT}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        role,
        personal_data: { full_name: fullName, phone: phone || null },
        company: company || null,
        photo_base64: capturedPhotoBase64,
        face_hash: capturedFaceHash
      })
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Registration failed', 'error');
      return;
    }

    // Store user temporarily for challenge
    CURRENT_USER = data.user;

    if (data.requires_challenge) {
      showToast('Registration received! Complete the coding challenge.', 'success');
      setTimeout(() => {
        navigateTo('challenge');
        loadCodingChallenge(data.user.id);
      }, 1000);
    } else {
      showSuccessModal('Account Created!', 'Your account is pending admin approval. You will be notified once approved.');
      setTimeout(() => navigateTo('landing'), 3000);
    }

  } catch (err) {
    console.error('Signup error', err);
    showToast('Unable to reach API', 'error');
  }
}

// ==================
// CODING CHALLENGE
// ==================
async function loadCodingChallenge(seekerId) {
  try {
    const res = await fetch(`${API_ROOT}/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seeker_id: seekerId })
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Failed to load challenge', 'error');
      return;
    }

    if (data.already_passed) {
      showSuccessModal('Challenge Already Passed', 'Your account is pending admin approval.');
      return;
    }

    currentChallengeId = data.challenge_id;

    document.getElementById('challenge-problem').innerHTML = `
      <h3>📋 Problem</h3>
      <p>${data.challenge_text}</p>
      ${data.function_name ? `<p style="margin-top:8px; color: var(--yellow);">Function name: <code>${data.function_name}</code></p>` : ''}
    `;

    const testCasesEl = document.getElementById('challenge-test-cases');
    testCasesEl.innerHTML = `
      <h4>🧪 Test Cases</h4>
      ${data.test_cases.map((tc, i) => `
        <div class="test-case">
          <span class="test-case__label">Test ${i + 1}:</span>
          <code>Input: ${JSON.stringify(tc.input)}</code>
          <code>Expected: ${JSON.stringify(tc.expected)}</code>
        </div>
      `).join('')}
    `;

    document.getElementById('challenge-results').style.display = 'none';
    document.getElementById('challenge-code').value = '';
    updateEditorPlaceholder();

  } catch (err) {
    console.error('Challenge load error', err);
    showToast('Failed to load challenge', 'error');
  }
}

function updateEditorPlaceholder() {
  const lang = document.getElementById('challenge-language')?.value || 'javascript';
  const editor = document.getElementById('challenge-code');
  if (!editor) return;
  
  const templates = {
    javascript: `// Read inputs using process.stdin\nconst fs = require('fs');\nconst input = fs.readFileSync('/dev/stdin', 'utf-8').trim();\n\n// Your solution here\n`,
    python: `import sys\n# Read all input from stdin\nuser_input = sys.stdin.read().strip()\n\n# Your solution here\n`,
    java: `import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner scanner = new Scanner(System.in);\n        String input = scanner.hasNext() ? scanner.next() : "";\n        \n        // Your solution here\n    }\n}`,
    'c++': `#include <iostream>\n#include <string>\nusing namespace std;\n\nint main() {\n    string input;\n    cin >> input;\n    \n    // Your solution here\n    return 0;\n}`,
    c: `#include <stdio.h>\n\nint main() {\n    char input[100];\n    scanf("%s", input);\n    \n    // Your solution here\n    return 0;\n}`,
    rust: `use std::io::{self, Read};\n\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    \n    // Your solution here\n}`,
    go: `package main\n\nimport (\n\t"fmt"\n\t"io/ioutil"\n\t"os"\n)\n\nfunc main() {\n\tbytes, _ := ioutil.ReadAll(os.Stdin)\n\tinput := string(bytes)\n\n\t// Your solution here\n}`
  };
  
  // Only override if empty or already contains a template
  const current = editor.value.trim();
  const isTemplate = Object.values(templates).some(t => current === t.trim());
  if (!current || isTemplate) {
    editor.value = templates[lang] || templates.javascript;
  }
}

async function submitChallenge() {
  const code = document.getElementById('challenge-code').value.trim();
  const language = document.getElementById('challenge-language').value;
  
  if (!code) {
    showToast('Please write your solution first', 'error');
    return;
  }
  if (!currentChallengeId) {
    showToast('No active challenge', 'error');
    return;
  }

  try {
    const btn = document.getElementById('btn-submit-challenge');
    btn.textContent = '⏳ Executing...';
    btn.disabled = true;

    const res = await fetch(`${API_ROOT}/challenge/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challenge_id: currentChallengeId, solution_code: code, language })
    });

    const data = await res.json();
    btn.textContent = '🚀 Submit Solution';
    btn.disabled = false;
    
    const resultsEl = document.getElementById('challenge-results');
    resultsEl.style.display = 'block';

    resultsEl.innerHTML = `
      <h3>${data.passed ? '🎉 All Tests Passed!' : '❌ Some Tests Failed'}</h3>
      <p style="color: var(--text-secondary); margin-bottom: 12px;">${data.message}</p>
      ${data.results ? data.results.map((r, i) => `
        <div class="test-result ${r.passed ? 'test-result--pass' : 'test-result--fail'}">
          <span class="test-result__badge">${r.passed ? '✓' : '✗'}</span>
          <span>Test ${i + 1}: Expected <code>${typeof r.expected === 'string' ? r.expected.replace(/\\n/g, '<br>') : JSON.stringify(r.expected)}</code>, Got <code>${r.got ? (typeof r.got === 'string' ? r.got.replace(/\\n/g, '<br>') : JSON.stringify(r.got)) : 'null'}</code>${r.error ? ` <br><span style="color:var(--red); font-size:0.8rem;">(Error: ${r.error})</span>` : ''}</span>
        </div>
      `).join('') : ''}
    `;

    if (data.passed) {
      showToast('Result submitted! Account pending review.', 'success');
      setTimeout(() => {
        logout();
        showSuccessModal('🚀 Challenge Submitted!', 'Great job! Your code passed all tests and is now being verified by our admin team.');
      }, 1500);
    } else {
      showToast('Results submitted for manual review.', 'info');
      setTimeout(() => {
        logout();
        showSuccessModal('🧪 Result Under Review', 'Some tests did not pass, but your attempt has been sent for manual assessment. Our team will review your code soon.');
      }, 3000);
    }

  } catch (err) {
    console.error('Challenge submit error', err);
    showToast('Submission failed', 'error');
  }
}

// ==================
// LOGIN
// ==================
async function handleLogin(event) {
  event?.preventDefault?.();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value.trim();

  if (!email || !password) { showToast('Please enter email and password', 'error'); return; }

  try {
    const res = await fetch(`${API_ROOT}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Login failed', 'error'); return; }

    setCurrentUser(data.user);
    showSuccessModal('Welcome back!', `Logged in as ${data.user.masked_username || data.user.role}.`);
    setTimeout(() => {
      navigateTo(data.user.role === 'seeker' ? 'search' : 'dashboard');
    }, 1500);
  } catch (err) {
    showToast('Unable to reach API', 'error');
  }
}

async function handleAdminLogin(event) {
  event?.preventDefault?.();
  const email = document.getElementById('admin-email').value.trim();
  const password = document.getElementById('admin-password').value.trim();

  if (!email || !password) { showToast('Enter admin credentials', 'error'); return; }

  try {
    const res = await fetch(`${API_ROOT}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'Admin login failed', 'error'); return; }

    setCurrentUser(data.user);
    showSuccessModal('Admin Access Granted', 'Welcome to the moderation panel.');
    setTimeout(() => navigateTo('admin'), 1500);
  } catch (err) {
    showToast('Unable to reach API', 'error');
  }
}

function logout() { setCurrentUser(null); showToast('Logged out', 'success'); navigateTo('landing'); }

// ==================
// PROOF VAULT
// ==================
async function renderProofs() {
  const grid = document.getElementById('proofs-grid');
  const inboxList = document.getElementById('inbox-list');
  const vaultSection = document.getElementById('seeker-vault-section');
  const requestsSection = document.getElementById('provider-requests-section');

  if (!CURRENT_USER) return;

  // Toggle Visibility
  if (CURRENT_USER.role === 'seeker') {
    vaultSection?.classList.remove('hidden');
    requestsSection?.classList.add('hidden');
  } else {
    vaultSection?.classList.add('hidden');
    requestsSection?.classList.remove('hidden');
    renderRaisedRequests();
  }

  try {
    // 1. Fetch Proofs (Works)
    const proofsRes = await fetch(`${API_ROOT}/proofs/${CURRENT_USER.id}`);
    const proofsData = await proofsRes.json();
    const proofs = proofsData.proofs || [];

    // 2. Fetch Hire History (Requests)
    const hiresRes = await fetch(`${API_ROOT}/hire/user/${CURRENT_USER.id}`);
    const hiresData = await hiresRes.json();
    const hireCount = hiresData.count || 0;

    // Update Statistics Labels
    const totalLabel = document.getElementById('label-total-proofs');
    const verifiedLabel = document.getElementById('label-verified-proofs');
    
    if (CURRENT_USER.role === 'seeker') {
      if (totalLabel) totalLabel.textContent = 'Total Works';
      if (verifiedLabel) verifiedLabel.textContent = 'Verified Proofs';
    } else {
      if (totalLabel) totalLabel.textContent = 'Requests Raised';
      if (verifiedLabel) verifiedLabel.textContent = 'Active Hires';
    }

    // Update Statistics Values
    const verifiedCount = proofs.filter(p => p.verification_status === 'verified').length;
    document.getElementById('stats-total-proofs').textContent = (CURRENT_USER.role === 'seeker') ? proofs.length : hireCount;
    document.getElementById('stats-verified-proofs').textContent = (CURRENT_USER.role === 'seeker') ? verifiedCount : hireCount;
    document.getElementById('stats-hire-requests').textContent = hireCount;
    
    // Only render grid if seeker
    if (CURRENT_USER.role === 'seeker') {
      grid.innerHTML = '';
      const uploadCard = document.getElementById('upload-card');
      if (uploadCard) grid.appendChild(uploadCard);

      proofs.forEach((p, i) => {
        const card = document.createElement('div');
        card.className = 'proof-card';
        card.style.animation = `fadeInUp 0.5s ease-out ${i * 0.08}s both`;

        const statusLabel = { verified: '✓ Verified', pending: '⏳ Pending', rejected: '❌ Rejected' };
        const statusClass = { verified: 'proof-card__badge--verified', pending: 'proof-card__badge--pending', rejected: 'proof-card__badge--removed' };
        const vs = p.verification_status || 'pending';
        const isText = p.file_url && p.file_url.startsWith('text:');
        const fileLink = isText ? '#' : `http://localhost:3001${p.file_url}`;

        card.innerHTML = `
          <div class="proof-card__top">
            <div class="proof-card__file-icon">${isText ? '📝' : '📄'}</div>
            <span class="proof-card__badge ${statusClass[vs] || ''}">${statusLabel[vs] || vs}</span>
          </div>
          <h3 class="proof-card__name">${p.skill_tag}</h3>
          <p class="proof-card__meta">Uploaded ${new Date(p.created_at).toLocaleDateString()}</p>
          <div class="proof-card__tags">
            <span class="skill-tag">${p.skill_tag}</span>
            ${!isText ? `<a href="${fileLink}" target="_blank" class="skill-tag" style="background: var(--yellow-dim); color: var(--yellow); text-decoration: none;">🔗 View File</a>` : ''}
          </div>
        `;
        grid.appendChild(card);
      });
    }
  } catch (err) {
    console.warn('Dashboard load error:', err);
  }
}

async function renderRaisedRequests() {
  const list = document.getElementById('hire-requests-list');
  if (!list || !CURRENT_USER) return;

  try {
    const res = await fetch(`${API_ROOT}/hire/user/${CURRENT_USER.id}`);
    const data = await res.json();
    const asClient = data.asClient || [];

    if (asClient.length === 0) {
      list.innerHTML = '<p style="padding: 20px; text-align: center; color: var(--text-muted);">No hire requests raised yet. Start by finding talent!</p>';
      return;
    }

    list.innerHTML = asClient.map(h => `
      <div class="inbox-item">
        <div class="inbox-item__avatar">💼</div>
        <div class="inbox-item__info">
          <div class="inbox-item__name">
            Request for ${h.skill_required || 'Talent'}
            <span class="inbox-item__time">${new Date(h.created_at).toLocaleDateString()}</span>
          </div>
          <div class="inbox-item__snippet">Status: <strong>${h.status.toUpperCase()}</strong></div>
        </div>
      </div>
    `).join('');
  } catch (err) {
    console.error('Raised requests error:', err);
  }
}

// ==================
// SEARCH
// ==================
const PROFILES_DATA = [];

function renderProfiles(profiles) {
  const grid = document.getElementById('results-grid');
  const count = document.getElementById('results-count');
  if (!grid) return;
  grid.innerHTML = '';
  count.innerHTML = `Showing <span>${profiles.length}</span> anonymous profiles`;

  profiles.forEach((profile, i) => {
    const card = document.createElement('div');
    card.className = 'profile-card';
    card.style.animation = `fadeInUp 0.5s ease-out ${i * 0.1}s both`;
    card.innerHTML = `
      <div class="profile-card__header">
        <div class="profile-card__avatar">🔒</div>
        <div class="profile-card__info">
          <h3>${profile.masked_username || 'Anonymous Talent'}</h3>
          <p>${profile.verified_proofs || 0} verified proofs</p>
        </div>
        <div class="profile-card__match">${profile.match || '--'}% match</div>
      </div>
      <div class="profile-card__skills">
        ${(profile.skills || []).map(s => `<span class="skill-tag">${s}</span>`).join('')}
      </div>
      <div class="profile-card__footer">
        <button class="btn btn--secondary btn--sm" onclick="openViewProofsModal('${profile.seeker_id || profile.id}')">View Proofs</button>
        <button class="btn btn--info btn--sm" onclick="openChatModal('${profile.seeker_id || profile.id}')">💬 Chat</button>
        <button class="btn btn--primary btn--sm" onclick="openHireModal('${profile.seeker_id || profile.id}')">Hire</button>
      </div>
    `;
    grid.appendChild(card);
  });
}

async function handleSearch() {
  const query = document.getElementById('search-input').value.trim();
  if (!query) { renderProfiles([]); return; }

  let url = `${API_ROOT}/seekers?limit=20`;
  
  // Smart Search Detection
  const q = query.toLowerCase();
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (uuidRegex.test(query)) {
    url += `&id=${encodeURIComponent(query)}`;
  } else if (q.includes('#') || (q.length <= 8 && /^[0-9a-f]+$/i.test(q))) {
    // Looks like Seeker#ID or just a hex ID
    url += `&username=${encodeURIComponent(query)}`;
  } else {
    url += `&skill=${encodeURIComponent(query)}`;
  }

  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await res.json();
    const mapped = (data.seekers || []).map(p => ({
      ...p,
      match: Math.min(98, 80 + (p.verified_proofs || 0) * 2)
    }));
    renderProfiles(mapped);
  } catch (err) {
    showToast('Search failed', 'error');
  }
}

function filterSkill(filter, chipEl) {
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  chipEl.classList.add('active');
  document.getElementById('search-input').value = filter === 'all' ? '' : filter.replace('-', ' ');
  handleSearch();
}

// ==================
// ADMIN PANEL
// ==================
async function refreshAdminData() {
  if (!CURRENT_USER || CURRENT_USER.role !== 'admin') return;

  const key = 'admin-demo-key';
  try {
    const [usersRes, proofsRes, projectsRes, complaintsRes, challengesRes, auditRes] = await Promise.all([
      fetch(`${API_ROOT}/admin/users?admin_key=${key}`),
      fetch(`${API_ROOT}/admin/proofs?admin_key=${key}`),
      fetch(`${API_ROOT}/admin/projects?admin_key=${key}`),
      fetch(`${API_ROOT}/admin/complaints?admin_key=${key}`),
      fetch(`${API_ROOT}/admin/challenges?admin_key=${key}`),
      fetch(`${API_ROOT}/admin/audit?admin_key=${key}`)
    ]);

    const users = (await usersRes.json()).users || [];
    const proofs = (await proofsRes.json()).proofs || [];
    const projects = (await projectsRes.json()).projects || [];
    const complaints = (await complaintsRes.json()).complaints || [];
    const challenges = (await challengesRes.json()).challenges || [];
    const auditLogs = (await auditRes.json()).logs || [];

    // Pending users
    const pending = users.filter(u => u.status === 'pending');
    document.querySelector('#admin-pending-table tbody').innerHTML = pending.length === 0
      ? '<tr><td colspan="7" style="text-align:center; opacity:0.5;">No pending users</td></tr>'
      : pending.map(u => `
        <tr>
          <td>${u.photo_url ? `<img src="http://localhost:3001${u.photo_url}" class="admin-photo" />` : '—'}</td>
          <td>${u.email}</td>
          <td>${u.role}</td>
          <td>${u.personal_data?.full_name || u.name || '—'}</td>
          <td>
            ${u.role === 'seeker' ? (() => {
              const ch = challenges.find(c => c.seeker_id === u.id);
              if (!ch) return '<span class="admin-badge admin-badge--secondary" title="User skipped or hasn\'t started the test.">⏩ Skipped</span>';
              return ch.passed 
                ? '<span class="admin-badge admin-badge--verified" title="All tests passed">✓ Passed</span>' 
                : '<span class="admin-badge admin-badge--rejected" title="Some tests failed. Reviewing manually.">❌ Failed</span>';
            })() : '—'}
          </td>
          <td>${new Date(u.created_at).toLocaleDateString()}</td>
          <td>
            <button class="btn btn--success btn--sm" onclick="adminApprove('${u.id}')">✓ Approve</button>
            <button class="btn btn--red btn--sm" onclick="adminReject('${u.id}')">✗ Reject</button>
          </td>
        </tr>
      `).join('');

    // All users
    const statusBadge = (s) => {
      const map = { approved: 'verified', banned: 'banned', pending: 'pending', rejected: 'rejected' };
      return `<span class="admin-badge admin-badge--${map[s] || 'pending'}">${s}</span>`;
    };
    document.querySelector('#admin-users-table tbody').innerHTML = users.map(u => {
      const displayName = u.role === 'seeker' ? (u.masked_username || '—') : (u.company || u.name || u.email);
      return `
        <tr${u.status === 'banned' ? ' class="row--banned"' : ''}>
          <td>${u.photo_url ? `<img src="http://localhost:3001${u.photo_url}" class="admin-photo" />` : '—'}</td>
          <td>${u.email}</td>
          <td>${u.role}</td>
          <td>${displayName}</td>
          <td>${statusBadge(u.status)}</td>
          <td>${new Date(u.created_at).toLocaleDateString()}</td>
          <td>
            ${u.role !== 'admin' ? (u.status === 'banned'
              ? `<button class="btn btn--success btn--sm" onclick="adminBan('${u.id}','unban')">Unban</button>
                 <button class="btn btn--red btn--sm" onclick="adminDeleteUser('${u.id}')">🗑 Delete</button>`
              : `<button class="btn btn--red btn--sm" onclick="adminBan('${u.id}','ban')">Ban</button>`) : ''}
            <button class="btn btn--secondary btn--sm" onclick="adminEmail('${u.id}')">Email</button>
          </td>
        </tr>
      `;
    }).join('');

    // Banned users tab
    const banned = users.filter(u => u.status === 'banned');
    document.querySelector('#admin-banned-table tbody').innerHTML = banned.length === 0
      ? '<tr><td colspan="6" style="text-align:center; opacity:0.5;">No banned users found. System is clean.</td></tr>'
      : banned.map(u => `
        <tr>
          <td>${u.photo_url ? `<img src="http://localhost:3001${u.photo_url}" class="admin-photo" />` : '—'}</td>
          <td>${u.email}</td>
          <td>${u.role}</td>
          <td>${u.company || u.name || '—'}</td>
          <td>${new Date(u.created_at).toLocaleDateString()}</td>
          <td>
            <button class="btn btn--success btn--sm" onclick="adminBan('${u.id}','unban')">Unban</button>
            <button class="btn btn--red btn--sm" onclick="adminDeleteUser('${u.id}')">🗑 Permanently Delete</button>
          </td>
        </tr>
      `).join('');

    // Proofs
    const verifyBadge = (vs) => `<span class="admin-badge admin-badge--${vs === 'verified' ? 'verified' : vs === 'rejected' ? 'rejected' : 'pending'}">${vs || 'pending'}</span>`;
    document.querySelector('#admin-proofs-table tbody').innerHTML = proofs.length === 0
      ? '<tr><td colspan="5" style="text-align:center; opacity:0.5;">No proofs to show.</td></tr>'
      : proofs.map(p => `
        <tr>
          <td title="${p.id}">${p.id.substring(0,8)}…</td>
          <td>${p.masked_username || p.user_id.substring(0,8)}</td>
          <td>${p.skill_tag}</td>
          <td>${verifyBadge(p.verification_status)}</td>
          <td>
            ${p.verification_status !== 'verified' ? `<button class="btn btn--success btn--sm" onclick="adminVerify('${p.id}','verified')">✓</button>` : ''}
            ${p.verification_status !== 'rejected' ? `<button class="btn btn--secondary btn--sm" onclick="adminVerify('${p.id}','rejected')">✗</button>` : ''}
            <button class="btn btn--red btn--sm" onclick="adminFlag('proof','${p.id}','remove')">🗑</button>
          </td>
        </tr>
      `).join('');

    // Projects
    document.querySelector('#admin-projects-table tbody').innerHTML = projects.length === 0
      ? '<tr><td colspan="5" style="text-align:center; opacity:0.5;">No projects created yet.</td></tr>'
      : projects.map(pr => `
        <tr>
          <td title="${pr.id}">${pr.id.substring(0,8)}…</td>
          <td>${pr.masked_username || pr.client_id.substring(0,8)}</td>
          <td>${pr.skill_required}</td>
          <td>${pr.status}</td>
          <td>
            <button class="btn btn--secondary btn--sm" onclick="adminFlag('project','${pr.id}','flag')">Flag</button>
            <button class="btn btn--red btn--sm" onclick="adminFlag('project','${pr.id}','remove')">🗑</button>
          </td>
        </tr>
      `).join('');

    // Complaints
    document.querySelector('#admin-complaints-table tbody').innerHTML = complaints.length === 0
      ? '<tr><td colspan="6" style="text-align:center; opacity:0.5;">No complaints</td></tr>'
      : complaints.map(c => `
        <tr>
          <td>${c.reporter_email || c.reporter_id.substring(0,8)}</td>
          <td>${c.target_email || c.target_id.substring(0,8)}</td>
          <td>${c.description.substring(0,60)}${c.description.length > 60 ? '…' : ''}</td>
          <td><span class="admin-badge admin-badge--${c.status === 'resolved' ? 'verified' : c.status === 'dismissed' ? 'rejected' : 'pending'}">${c.status}</span></td>
          <td>${new Date(c.timestamp).toLocaleDateString()}</td>
          <td>
            ${c.status === 'open' ? `
              <button class="btn btn--success btn--sm" onclick="adminResolveComplaint('${c.id}','resolved')">Resolve</button>
              <button class="btn btn--secondary btn--sm" onclick="adminResolveComplaint('${c.id}','dismissed')">Dismiss</button>
            ` : '—'}
          </td>
        </tr>
      `).join('');

    // Challenges
    document.querySelector('#admin-challenges-table tbody').innerHTML = challenges.length === 0
      ? '<tr><td colspan="4" style="text-align:center; opacity:0.5;">No challenges attempted yet.</td></tr>'
      : challenges.map(c => `
        <tr>
          <td>${c.email || c.seeker_id.substring(0,8)}</td>
          <td>${c.challenge_text.substring(0,50)}…</td>
          <td>
            <span class="admin-badge admin-badge--${c.passed ? 'verified' : 'rejected'}">
              ${c.passed ? '✓ Passed' : '❌ Failed'}
            </span>
          </td>
          <td>${new Date(c.timestamp).toLocaleDateString()}</td>
        </tr>
      `).join('');

    // Audit log
    document.querySelector('#admin-audit-table tbody').innerHTML = auditLogs.length === 0
      ? '<tr><td colspan="5" style="text-align:center; opacity:0.5;">Audit log is empty.</td></tr>'
      : auditLogs.map(a => `
        <tr>
          <td>${a.admin_email || a.admin_id.substring(0,8)}</td>
          <td>${a.action}</td>
          <td>${a.target_type ? `${a.target_type}:${(a.target_id || '').substring(0,8)}` : '—'}</td>
          <td>${a.details || '—'}</td>
          <td>${new Date(a.timestamp).toLocaleString()}</td>
        </tr>
      `).join('');

  } catch (err) {
    console.error('Admin refresh error', err);
    showToast('Unable to load admin data', 'error');
  }
}

// Admin action functions
async function adminApprove(userId) {
  if (!confirm('Approve this user?')) return;
  try {
    const res = await fetch(`${API_ROOT}/admin/approve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    if (res.ok) {
        showToast(d.message || 'User approved successfully!', 'success');
        refreshAdminData();
    } else {
        showToast(`Approval failed: ${d.error || 'Unknown error'}`, 'error');
        console.error('Approve failure', d);
    }
  } catch (e) { 
    showToast('Network error during approval', 'error'); 
    console.error('Approve exception', e);
  }
}

async function adminReject(userId) {
  const reason = prompt('Rejection reason (optional):');
  try {
    const res = await fetch(`${API_ROOT}/admin/reject`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, reason, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed', 'error'); }
}

async function adminBan(userId, action) {
  if (!confirm(`${action} this user?`)) return;
  try {
    const res = await fetch(`${API_ROOT}/admin/ban`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, action, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed', 'error'); }
}

async function adminDeleteUser(userId) {
  if (!confirm('PERMANENTLY delete this user? This action cannot be undone.')) return;
  try {
    const res = await fetch(`${API_ROOT}/admin/users/${userId}?admin_key=admin-demo-key&admin_id=${CURRENT_USER?.id}`, {
      method: 'DELETE'
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed to delete', 'error'); }
}

async function adminVerify(proofId, status) {
  try {
    const res = await fetch(`${API_ROOT}/admin/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof_id: proofId, status, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed', 'error'); }
}

async function adminFlag(type, id, action) {
  if (action === 'remove' && !confirm('Permanently remove?')) return;
  try {
    const res = await fetch(`${API_ROOT}/admin/flag`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id, action, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed', 'error'); }
}

async function adminEmail(userId) {
  const subject = prompt('Email subject:');
  const message = prompt('Email message:');
  if (!subject || !message) return;
  try {
    const res = await fetch(`${API_ROOT}/admin/email`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, subject, message, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
  } catch (e) { showToast('Failed', 'error'); }
}

async function adminResolveComplaint(complaintId, status) {
  try {
    const res = await fetch(`${API_ROOT}/admin/complaints/${complaintId}/resolve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, admin_key: 'admin-demo-key', admin_id: CURRENT_USER?.id })
    });
    const d = await res.json();
    showToast(d.message || d.error, res.ok ? 'success' : 'error');
    if (res.ok) refreshAdminData();
  } catch (e) { showToast('Failed', 'error'); }
}

function reportChatUser() {
  if (!activeChatPartnerId || !CURRENT_USER) return;
  const desc = prompt('Describe the issue (min 10 characters):');
  if (!desc || desc.length < 10) { showToast('Description too short', 'error'); return; }
  fetch(`${API_ROOT}/complaints`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reporter_id: CURRENT_USER.id, target_id: activeChatPartnerId, description: desc })
  }).then(r => r.json()).then(d => showToast(d.message || d.error, d.complaint_id ? 'success' : 'error'))
    .catch(() => showToast('Report failed', 'error'));
}

async function openViewProofsModal(seekerId) {
  openModal('view-proofs-modal');
  const grid = document.getElementById('view-proofs-grid');
  grid.innerHTML = '<p style="color: var(--text-muted);">Loading proofs...</p>';
  try {
    const res = await fetch(`${API_ROOT}/seekers/${seekerId}`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    
    if (!data.seeker.proofs || data.seeker.proofs.length === 0) {
      grid.innerHTML = '<p style="color: var(--text-muted);">No proofs uploaded yet.</p>';
      return;
    }

    grid.innerHTML = data.seeker.proofs.map(p => {
      const isText = p.file_url && p.file_url.startsWith('text:');
      const fileLink = isText ? '#' : `http://localhost:3001${p.file_url}`;
      return `
        <div style="background: var(--bg-card); border: 1px solid var(--border); padding: 12px; border-radius: var(--radius-sm);">
          <div style="display:flex; justify-content:space-between; margin-bottom: 8px;">
            <strong>${p.skill_tag}</strong>
            <span style="font-size:0.75rem; padding: 2px 6px; border-radius: 4px; background: ${p.verification_status === 'verified' ? 'var(--green-dim)' : 'var(--bg-secondary)'}; color: ${p.verification_status === 'verified' ? 'var(--green)' : 'var(--text-muted)'};">${p.verification_status || 'pending'}</span>
          </div>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 8px;">Uploaded: ${new Date(p.created_at).toLocaleDateString()}</p>
          ${!isText ? `<a href="${fileLink}" target="_blank" class="skill-tag" style="background: var(--yellow-dim); color: var(--yellow); text-decoration: none; font-size: 0.75rem; padding: 4px 8px; border-radius: 4px; display: inline-block;">🔗 View File</a>` : ''}
        </div>
      `;
    }).join('');
  } catch (err) {
    grid.innerHTML = '<p style="color: var(--red);">Failed to load proofs</p>';
  }
}

function openUploadModal() {
  if (!CURRENT_USER) { showToast('Login first', 'error'); return; }
  document.getElementById('proof-title-input').value = '';
  document.getElementById('proof-skill-input').value = '';
  document.getElementById('proof-file-input').value = '';
  document.getElementById('selected-file-name').textContent = '';
  openModal('upload-modal');
}

async function submitProof() {
  const title = document.getElementById('proof-title-input').value.trim();
  const skill = document.getElementById('proof-skill-input').value.trim();
  const fileInput = document.getElementById('proof-file-input');
  const file = fileInput.files[0];

  if (!title || !skill || !CURRENT_USER) { showToast('Fill in all fields', 'error'); return; }
  if (!file) { showToast('Please select a file to upload', 'error'); return; }

  const formData = new FormData();
  formData.append('user_id', CURRENT_USER.id);
  formData.append('skill_tag', skill);
  formData.append('title', title);
  formData.append('file', file);

  try {
    const btn = document.getElementById('btn-submit-proof');
    btn.disabled = true;
    btn.textContent = '⏳ Uploading...';

    const res = await fetch(`${API_ROOT}/proofs`, {
      method: 'POST',
      body: formData
    });
    const d = await res.json();
    if (!res.ok) { throw new Error(d.error || 'Upload failed'); }
    
    closeModal('upload-modal');
    showToast('Proof uploaded successfully!', 'success');
    renderProofs();
  } catch (e) { 
    showToast(e.message, 'error'); 
  } finally {
    const btn = document.getElementById('btn-submit-proof');
    btn.disabled = false;
    btn.textContent = 'Upload Proof';
  }
}

function showSuccessModal(title, desc) {
  document.getElementById('success-title').textContent = title;
  document.getElementById('success-desc').textContent = desc;
  openModal('success-modal');
}

function openModal(id) { const m = document.getElementById(id); if (m) { m.classList.add('active'); document.body.style.overflow = 'hidden'; } }
function closeModal(id) { const m = document.getElementById(id); if (m) { m.classList.remove('active'); document.body.style.overflow = ''; } }

// ==================
// LEADERBOARD
// ==================
async function renderLeaderboard() {
  const tbody = document.getElementById('rankings-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr class="rankings-empty"><td colspan="6">Loading...</td></tr>';

  try {
    const res = await fetch(`${API_ROOT}/seekers/ranked`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    const seekers = data.seekers || [];

    if (seekers.length === 0) {
      tbody.innerHTML = '<tr class="rankings-empty"><td colspan="6">No ranked seekers yet.</td></tr>';
      return;
    }

    // Update podium
    for (let i = 0; i < 3; i++) {
      const slot = document.getElementById(`podium-${i + 1}`);
      if (!slot) continue;
      if (seekers[i]) {
        slot.querySelector('.podium__id').textContent = seekers[i].masked_username || 'Anonymous';
        slot.querySelector('.podium__score').textContent = `${seekers[i].ai_score} pts`;
      }
    }

    tbody.innerHTML = seekers.map((s, i) => {
      const rank = i + 1;
      const badge = rank <= 3 ? ['🥇','🥈','🥉'][rank-1] : rank;
      return `
        <tr style="animation: fadeInUp 0.4s ease-out ${i * 0.05}s both;">
          <td class="rank-col"><span class="rank-badge">${badge}</span></td>
          <td>${s.masked_username || 'Anonymous'}</td>
          <td>${s.skills.slice(0,3).map(sk => `<span class="skill-tag-sm">${sk}</span>`).join('')}</td>
          <td>${s.total_proofs}</td>
          <td>${s.skill_diversity}</td>
          <td><span class="score-value">${s.ai_score}</span>${s.flagged ? ' ⚠️' : ''}</td>
        </tr>
      `;
    }).join('');
  } catch (e) {
    tbody.innerHTML = '<tr class="rankings-empty"><td colspan="6">Unable to load rankings.</td></tr>';
  }
}

// ==================
// TOAST
// ==================
let toastTimer = null;
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.className = 'toast';
  toast.classList.add(type === 'success' ? 'toast--success' : 'toast--error');
  toast.querySelector('.toast__icon').textContent = type === 'success' ? '✅' : '❌';
  toast.querySelector('.toast__text').textContent = message;
  toast.classList.add('active');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('active'), 3500);
}

// ==================
// INIT
// ==================
document.addEventListener('DOMContentLoaded', () => {
  console.log('ProofHire v2.0 initializing...');

  // Restore Session
  const storedUser = localStorage.getItem('proofhire_user');
  if (storedUser) {
    try {
      setCurrentUser(JSON.parse(storedUser));
      navigateTo(CURRENT_USER.role === 'seeker' ? 'dashboard' : 'search');
    } catch (e) {
      localStorage.removeItem('proofhire_user');
    }
  } else {
    navigateTo('landing');
  }

  // Navbar links
  document.querySelectorAll('.navbar__link[data-target]').forEach(link => {
    link.addEventListener('click', (e) => { e.preventDefault(); navigateTo(link.dataset.target); });
  });
  document.querySelector('.navbar__logo')?.addEventListener('click', (e) => { e.preventDefault(); navigateTo('landing'); });
  document.getElementById('link-logout')?.addEventListener('click', (e) => { e.preventDefault(); logout(); });

  // Landing buttons
  document.getElementById('btn-try-demo')?.addEventListener('click', () => navigateTo('signup'));
  document.getElementById('btn-browse')?.addEventListener('click', () => navigateTo('search'));
  document.getElementById('btn-admin-portal')?.addEventListener('click', () => navigateTo('admin-login'));
  document.querySelectorAll('.cta-box .btn').forEach(btn => btn.addEventListener('click', () => navigateTo('signup')));

  // Auth forms
  document.getElementById('signup-form')?.addEventListener('submit', handleSignup);
  document.getElementById('login-form')?.addEventListener('submit', handleLogin);
  document.getElementById('admin-login-form')?.addEventListener('submit', handleAdminLogin);

  // Navigation links
  document.getElementById('signup-to-login')?.addEventListener('click', () => navigateTo('login'));
  document.getElementById('login-to-signup')?.addEventListener('click', () => navigateTo('signup'));
  document.getElementById('login-to-admin')?.addEventListener('click', () => navigateTo('admin-login'));
  document.getElementById('admin-to-login')?.addEventListener('click', () => navigateTo('login'));

  // Webcam
  document.getElementById('btn-start-camera')?.addEventListener('click', startCamera);
  document.getElementById('btn-capture-photo')?.addEventListener('click', capturePhoto);
  document.getElementById('btn-retake-photo')?.addEventListener('click', retakePhoto);

  // Role toggle — show/hide company field
  document.getElementById('signup-role')?.addEventListener('change', (e) => {
    const companyGroup = document.getElementById('signup-company-group');
    companyGroup.style.display = e.target.value === 'provider' ? 'block' : 'none';
  });

  // Challenge
  document.getElementById('btn-submit-challenge')?.addEventListener('click', submitChallenge);

  // Upload logic
  document.getElementById('btn-upload-new')?.addEventListener('click', openUploadModal);
  document.getElementById('upload-card')?.addEventListener('click', openUploadModal);
  
  const uploadArea = document.getElementById('upload-area');
  const fileInput = document.getElementById('proof-file-input');
  
  uploadArea?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', handleFileSelect);
  
  // Drag and Drop
  uploadArea?.addEventListener('dragover', (e) => { e.preventDefault(); uploadArea.style.borderColor = 'var(--yellow)'; });
  uploadArea?.addEventListener('dragleave', () => { uploadArea.style.borderColor = ''; });
  uploadArea?.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.style.borderColor = '';
    if (e.dataTransfer.files.length) {
      fileInput.files = e.dataTransfer.files;
      handleFileSelect({ target: fileInput });
    }
  });

  document.getElementById('btn-submit-proof')?.addEventListener('click', submitProof);

  // Search
  document.getElementById('search-input')?.addEventListener('input', handleSearch);
  document.getElementById('btn-search')?.addEventListener('click', handleSearch);
  document.querySelectorAll('.filter-chip').forEach(chip => {
    chip.addEventListener('click', () => filterSkill(chip.dataset.filter, chip));
  });

  // Modals
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { overlay.classList.remove('active'); document.body.style.overflow = ''; } });
  });
  document.querySelector('#hire-modal .btn--secondary')?.addEventListener('click', () => closeModal('hire-modal'));
  document.getElementById('btn-confirm-hire')?.addEventListener('click', confirmHire);
  document.querySelector('#upload-modal .btn--secondary')?.addEventListener('click', () => closeModal('upload-modal'));
  document.querySelector('#success-modal .btn--primary')?.addEventListener('click', () => closeModal('success-modal'));
  document.querySelector('#chat-modal .btn--secondary')?.addEventListener('click', () => closeModal('chat-modal'));
  document.querySelector('#chat-modal .btn--primary')?.addEventListener('click', sendChatMessage);

  // Admin tabs
  document.querySelectorAll('.admin-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab)?.classList.add('active');
    });
  });

  // Leaderboard
  document.getElementById('btn-refresh-leaderboard')?.addEventListener('click', renderLeaderboard);

  // Escape to close modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active'));
      document.body.style.overflow = '';
    }
  });

  // Scroll animations
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.style.animation = 'fadeInUp 0.6s ease-out both'; observer.unobserve(entry.target); }
    });
  }, { threshold: 0.1 });
  document.querySelectorAll('.flow-card, .stat-card, .cta-box').forEach(el => { el.style.opacity = '0'; observer.observe(el); });

  console.log('ProofHire v2.0 ready!');
});
