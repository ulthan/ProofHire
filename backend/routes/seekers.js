/* =============================================
   SEEKERS ROUTES — Provider Search for Seekers
   ============================================= */

const { Router } = require('express');
const { queryAll, queryOne } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   GET /api/seekers
   Query: ?skill=tag  (required)
          ?limit=N    (optional, default 20)
          ?offset=N   (optional, default 0)
   Only shows approved seekers with masked usernames
   ───────────────────────────────────────────── */
router.get('/', (req, res) => {
  try {
    const { skill, id, username, limit = 20, offset = 0 } = req.query;

    let seekers = [];
    let total = 0;

    // 1. Search by ID
    if (id) {
      const seeker = queryOne(`
        SELECT u.id AS seeker_id, u.masked_username, u.created_at AS member_since,
               COUNT(p.id) AS total_proofs,
               SUM(CASE WHEN p.verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_proofs,
               GROUP_CONCAT(DISTINCT p.skill_tag) AS skills
        FROM users u
        LEFT JOIN proofs p ON u.id = p.user_id
        WHERE u.id = ? AND u.role = 'seeker' AND u.status = 'approved'
        GROUP BY u.id
      `, [id]);
      if (seeker) { seekers = [seeker]; total = 1; }
    }
    // 2. Search by Username
    else if (username) {
      // Case-insensitive prefix handling
      let searchTerm = username;
      if (!username.toLowerCase().startsWith('seeker#') && 
          !username.toLowerCase().startsWith('provider#') && 
          !username.toLowerCase().startsWith('admin#')) {
        searchTerm = `Seeker#${username}`;
      }
      
      const seeker = queryOne(`
        SELECT u.id AS seeker_id, u.masked_username, u.created_at AS member_since,
               COUNT(p.id) AS total_proofs,
               SUM(CASE WHEN p.verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_proofs,
               GROUP_CONCAT(DISTINCT p.skill_tag) AS skills
        FROM users u
        LEFT JOIN proofs p ON u.id = p.user_id
        WHERE u.masked_username = ? COLLATE NOCASE AND u.role = 'seeker' AND u.status = 'approved'
        GROUP BY u.id
      `, [searchTerm]);
      if (seeker) { seekers = [seeker]; total = 1; }
    }
    // 3. Search by Skill (Original)
    else if (skill) {
      const searchTerm = `%${skill.toLowerCase().trim()}%`;
      const limitNum = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
      const offsetNum = Math.max(parseInt(offset) || 0, 0);

      seekers = queryAll(`
        SELECT u.id AS seeker_id, u.masked_username, u.created_at AS member_since,
               COUNT(p.id) AS total_proofs,
               SUM(CASE WHEN p.verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_proofs,
               GROUP_CONCAT(DISTINCT p.skill_tag) AS skills
        FROM users u
        INNER JOIN proofs p ON u.id = p.user_id
        WHERE u.role = 'seeker' AND u.status = 'approved' AND p.skill_tag LIKE ?
        GROUP BY u.id
        ORDER BY verified_proofs DESC, total_proofs DESC
        LIMIT ? OFFSET ?
      `, [searchTerm, limitNum, offsetNum]);

      const countRow = queryOne(`
        SELECT COUNT(DISTINCT u.id) AS count
        FROM users u
        INNER JOIN proofs p ON u.id = p.user_id
        WHERE u.role = 'seeker' AND u.status = 'approved' AND p.skill_tag LIKE ?
      `, [searchTerm]);
      total = countRow ? countRow.count : 0;
    } else {
      return res.status(400).json({ error: 'skill, id, or username query parameter is required' });
    }

    // Enrich each seeker with proof samples (hide real user ID)
    const enrichedSeekers = seekers.map(seeker => {
      const proofs = queryAll(`
        SELECT id, skill_tag, file_url, verification_status, created_at
        FROM proofs WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 5
      `, [seeker.seeker_id]);

      return {
        seeker_id: seeker.seeker_id,
        masked_username: seeker.masked_username || 'Anonymous',
        member_since: seeker.member_since,
        total_proofs: seeker.total_proofs,
        verified_proofs: seeker.verified_proofs,
        skills: seeker.skills ? seeker.skills.split(',') : [],
        proof_samples: proofs
      };
    });

    res.json({
      query: skill,
      total: totalRow ? totalRow.count : 0,
      limit: limitNum,
      offset: offsetNum,
      seekers: enrichedSeekers
    });

  } catch (err) {
    console.error('[SEEKERS] Search error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/seekers/ranked
   Enhanced AI ranking with coding challenge + verification factors
   ───────────────────────────────────────────── */
router.get('/ranked', (req, res) => {
  try {
    const seekers = queryAll(`
      SELECT
        u.id AS seeker_id,
        u.masked_username,
        u.created_at AS member_since,
        COUNT(p.id) AS total_proofs,
        COUNT(DISTINCT p.skill_tag) AS skill_diversity,
        SUM(CASE WHEN p.verification_status = 'verified' THEN 1 ELSE 0 END) AS verified_proofs,
        GROUP_CONCAT(DISTINCT p.skill_tag) AS skills
      FROM users u
      LEFT JOIN proofs p ON u.id = p.user_id
      WHERE u.role = 'seeker' AND u.status = 'approved'
      GROUP BY u.id
      HAVING total_proofs > 0
    `);

    // Enhanced AI ranking algorithm
    const rankedSeekers = seekers.map(seeker => {
      const daysSinceJoin = Math.floor((Date.now() - new Date(seeker.member_since).getTime()) / (1000 * 60 * 60 * 24));
      const recencyBonus = Math.max(0, 1 - (daysSinceJoin / 365));

      // Check coding challenge
      const challenge = queryOne(
        'SELECT passed FROM coding_challenges WHERE seeker_id = ? AND passed = 1',
        [seeker.seeker_id]
      );
      const challengeBonus = challenge ? 1.5 : 1.0;

      // Verification ratio bonus
      const verificationRatio = seeker.total_proofs > 0 ? seeker.verified_proofs / seeker.total_proofs : 0;
      const verificationBonus = 1 + verificationRatio;

      // Anomaly detection: too many proofs too fast is suspicious
      const proofRate = seeker.total_proofs / Math.max(daysSinceJoin, 1);
      const anomalyPenalty = proofRate > 10 ? 0.5 : 1.0; // If >10 proofs/day, penalize

      // Final score
      const aiScore = seeker.total_proofs
        * seeker.skill_diversity
        * (1 + recencyBonus)
        * challengeBonus
        * verificationBonus
        * anomalyPenalty;

      return {
        seeker_id: seeker.seeker_id,
        masked_username: seeker.masked_username || 'Anonymous',
        member_since: seeker.member_since,
        total_proofs: seeker.total_proofs,
        verified_proofs: seeker.verified_proofs,
        skill_diversity: seeker.skill_diversity,
        skills: seeker.skills ? seeker.skills.split(',') : [],
        challenge_passed: !!challenge,
        ai_score: Math.round(aiScore * 100) / 100,
        flagged: proofRate > 10
      };
    });

    rankedSeekers.sort((a, b) => b.ai_score - a.ai_score);

    res.json({
      total: rankedSeekers.length,
      seekers: rankedSeekers
    });

  } catch (err) {
    console.error('[SEEKERS] Ranked error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/seekers/:seeker_id
   ───────────────────────────────────────────── */
router.get('/:seeker_id', (req, res) => {
  try {
    const { seeker_id } = req.params;

    const seeker = queryOne(
      `SELECT id AS seeker_id, masked_username, role, status, created_at AS member_since
       FROM users WHERE id = ? AND role = 'seeker' AND status = 'approved'`,
      [seeker_id]
    );

    if (!seeker) {
      return res.status(404).json({ error: 'Seeker not found' });
    }

    const proofs = queryAll(
      `SELECT id, skill_tag, file_url, verification_status, created_at
       FROM proofs WHERE user_id = ?
       ORDER BY created_at DESC`,
      [seeker_id]
    );

    const skills = [...new Set(proofs.map(p => p.skill_tag))];

    res.json({
      seeker: {
        seeker_id: seeker.seeker_id,
        masked_username: seeker.masked_username || 'Anonymous',
        member_since: seeker.member_since,
        total_proofs: proofs.length,
        skills,
        proofs
      }
    });

  } catch (err) {
    console.error('[SEEKERS] Get seeker error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
