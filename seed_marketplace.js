const { initDatabase, execute, queryOne } = require('./backend/database');
const crypto = require('crypto');

async function seed() {
  console.log('🚀 Seeding marketplace data (with correct schema)...');
  await initDatabase();

  // Helper to insert or ignore
  const insertUser = (id, email, role, status, name, company, masked) => {
    execute(`INSERT OR IGNORE INTO users (id, email, password_hash, role, status, name, company, masked_username) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, 
            [id, email, '$2b$10$YourHashedPasswordHere', role, status, name, company, masked]);
  };

  // 1. Create a Banned Seeker
  insertUser('demo-banned-01', 'trouble@example.com', 'seeker', 'banned', 'John Doe', null, 'Seeker#9999');
  
  // 2. Create a Pending Provider with a proof
  insertUser('demo-provider-01', 'dev@example.com', 'provider', 'approved', 'Alice Smith', 'Alice Code Lab', null);
  
  execute(`INSERT OR IGNORE INTO proofs (id, user_id, skill_tag, file_url, verification_status) 
           VALUES (?, ?, ?, ?, ?)`,
          ['demo-proof-01', 'demo-provider-01', 'React Expert', '/uploads/proofs/react.pdf', 'pending']);

  // 3. Create a Seeker who passed a challenge
  insertUser('demo-seeker-01', 'talent@example.com', 'seeker', 'pending', 'Bob Miller', null, 'Seeker#0001');
  
  execute(`INSERT OR IGNORE INTO coding_challenges (id, seeker_id, challenge_text, test_cases, solution_code, passed) 
           VALUES (?, ?, ?, ?, ?, ?)`,
          ['demo-ch-01', 'demo-seeker-01', 'Write a function to sum two numbers.', '[]', 'function sum(a,b){return a+b;}', 1]);

  // 4. Create a Seeker who FAILED a challenge (for admin review)
  insertUser('demo-seeker-02', 'newbie@example.com', 'seeker', 'pending', 'Charlie Brown', null, 'Seeker#0002');

  execute(`INSERT OR IGNORE INTO coding_challenges (id, seeker_id, challenge_text, test_cases, solution_code, passed) 
           VALUES (?, ?, ?, ?, ?, ?)`,
          ['demo-ch-02', 'demo-seeker-02', 'Write a function to return "hello".', '[]', 'function x(){return "hi";}', 0]);

  // 5. Create a Project
  execute(`INSERT OR IGNORE INTO projects (id, client_id, skill_required, description, status) 
           VALUES (?, ?, ?, ?, ?)`,
          ['demo-proj-01', 'demo-provider-01', 'Python/AI', 'Build a chatbot using GPT-4', 'open']);

  // 6. Create a Complaint
  execute(`INSERT OR IGNORE INTO complaints (id, reporter_id, target_id, description, status) 
           VALUES (?, ?, ?, ?, ?)`,
          ['demo-comp-01', 'demo-seeker-01', 'demo-provider-01', 'Provider was rude in chat.', 'open']);

  // 7. Audit log
  execute(`INSERT OR IGNORE INTO admin_audit_log (id, admin_id, action, target_type, target_id, details) 
           VALUES (?, ?, ?, ?, ?, ?)`,
          ['demo-audit-01', 'admin-0000', 'login', 'admin', 'admin-0000', 'Admin logged into dashboard']);

  console.log('✅ Seeding complete! Check your Admin Dashboard now.');
  process.exit(0);
}

seed().catch(err => {
  console.error('❌ Seeding failed:', err);
  process.exit(1);
});
