/* =============================================
   CHALLENGES ROUTES — Seeker Coding Challenges
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { queryOne, execute } = require('../database');

const router = Router();

// ========================
// CHALLENGE POOL
// ========================
const CHALLENGES = [
  {
    text: 'Write a program that simply prints "Hello World" to the standard output. (Ignore standard input).',
    testCases: [
      { input: '', expected: 'Hello World' }
    ]
  },
  {
    text: 'Write a program that takes a single number N from standard input, and prints the FizzBuzz sequence from 1 to N, each on a new line. For multiples of 3, output "Fizz". For multiples of 5, output "Buzz". For both, "FizzBuzz".',
    testCases: [
      { input: '5', expected: '1\n2\nFizz\n4\nBuzz' },
      { input: '15', expected: '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz' }
    ]
  },
  {
    text: 'Write a program that reads a string from standard input and prints "true" if the string is a palindrome (reads the same backwards and forwards), and "false" otherwise. Treat input as case-insensitive and ignore spaces. (Output exact string "true" or "false").',
    testCases: [
      { input: 'racecar', expected: 'true' },
      { input: 'hello', expected: 'false' }
    ]
  },
  {
    text: 'Write a program that reads a single string from standard input and prints the number of vowels (a, e, i, o, u) in it.',
    testCases: [
      { input: 'hello world', expected: '3' },
      { input: 'AEIOU', expected: '5' },
      { input: 'xyz', expected: '0' }
    ]
  },
  {
    text: 'Write a program that reads a string from standard input and prints the string reversed.',
    testCases: [
      { input: 'hello', expected: 'olleh' },
      { input: 'world', expected: 'dlrow' }
    ]
  },
  {
    text: 'Write a program that reads a space-separated list of numbers and prints their sum.',
    testCases: [
      { input: '1 2 3 4 5', expected: '15' },
      { input: '10 20 -5', expected: '25' }
    ]
  },
  {
    text: 'Write a program that reads a number N, and outputs the Nth Fibonacci number. fib(0)=0, fib(1)=1.',
    testCases: [
      { input: '10', expected: '55' },
      { input: '1', expected: '1' }
    ]
  },
  {
    text: 'Write a program that takes a string of words separated by spaces and capitalizes the first letter of each word.',
    testCases: [
      { input: 'hello world', expected: 'Hello World' },
      { input: 'javascript is fun', expected: 'Javascript Is Fun' }
    ]
  },
  {
    text: 'Write a program that reads a string and returns it with all duplicate consecutive characters reduced to a single character. (e.g. "aabbcc" -> "abc")',
    testCases: [
      { input: 'aabbcc', expected: 'abc' },
      { input: 'hello', expected: 'helo' }
    ]
  },
  {
    text: 'Write a program that takes a number N representing a year, and prints "true" if it is a leap year, and "false" otherwise.',
    testCases: [
      { input: '2024', expected: 'true' },
      { input: '2023', expected: 'false' }
    ]
  }
];

/* ─────────────────────────────────────────────
   POST /api/challenge
   Body: { seeker_id }
   Assign a random coding challenge to seeker
   ───────────────────────────────────────────── */
router.post('/', (req, res) => {
  try {
    const { seeker_id } = req.body;

    if (!seeker_id) {
      return res.status(400).json({ error: 'seeker_id is required' });
    }

    const user = queryOne('SELECT id, role, status FROM users WHERE id = ?', [seeker_id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.role !== 'seeker') {
      return res.status(400).json({ error: 'Only seekers can take coding challenges' });
    }

    // Check if seeker already has a pending challenge
    const existing = queryOne(
      'SELECT id, challenge_text, test_cases FROM coding_challenges WHERE seeker_id = ? AND passed = 0 ORDER BY timestamp DESC',
      [seeker_id]
    );
    if (existing) {
      return res.json({
        message: 'You already have a pending challenge',
        challenge_id: existing.id,
        challenge_text: existing.challenge_text,
        test_cases: JSON.parse(existing.test_cases).map(tc => ({
          input: tc.input,
          expected: tc.expected
        }))
      });
    }

    // Check if seeker already passed a challenge
    const passed = queryOne(
      'SELECT id FROM coding_challenges WHERE seeker_id = ? AND passed = 1',
      [seeker_id]
    );
    if (passed) {
      return res.json({ message: 'You have already passed a coding challenge', already_passed: true });
    }

    // Pick a random challenge
    const challenge = CHALLENGES[Math.floor(Math.random() * CHALLENGES.length)];
    const challengeId = uuidv4();

    const testCasesJson = JSON.stringify(challenge.testCases.map(tc => ({
      input: tc.input,
      expected: tc.expected
    })));

    execute(
      'INSERT INTO coding_challenges (id, seeker_id, challenge_text, test_cases) VALUES (?, ?, ?, ?)',
      [challengeId, seeker_id, challenge.text, testCasesJson]
    );

    res.status(201).json({
      message: 'Challenge assigned',
      challenge_id: challengeId,
      challenge_text: challenge.text,
      function_name: challenge.functionName,
      test_cases: challenge.testCases.map(tc => ({
        input: tc.input,
        expected: tc.expected
      }))
    });

  } catch (err) {
    console.error('[CHALLENGE] Assign error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/* ─────────────────────────────────────────────
   POST /api/challenge/submit
   Body: { challenge_id, solution_code }
   Auto-validate seeker's solution
   ───────────────────────────────────────────── */
router.post('/submit', async (req, res) => {
  try {
    const { challenge_id, solution_code, language = 'javascript' } = req.body;

    if (!challenge_id || !solution_code) {
      return res.status(400).json({ error: 'challenge_id and solution_code are required' });
    }

    const challenge = queryOne(
      'SELECT * FROM coding_challenges WHERE id = ?',
      [challenge_id]
    );
    if (!challenge) {
      return res.status(404).json({ error: 'Challenge not found' });
    }
    if (challenge.passed) {
      return res.json({ message: 'Challenge already passed', passed: true });
    }

    const PISTON_LANG_MAP = {
      javascript: { language: 'javascript', version: '*' },
      python: { language: 'python', version: '*' },
      java: { language: 'java', version: '*' },
      'c++': { language: 'c++', version: '*' },
      c: { language: 'c', version: '*' },
      rust: { language: 'rust', version: '*' },
      go: { language: 'go', version: '*' }
    };

    const runConfig = PISTON_LANG_MAP[language] || PISTON_LANG_MAP['javascript'];
    const testCases = JSON.parse(challenge.test_cases);
    const results = [];
    let allPassed = true;

    // Helper to normalize code output for robust comparison
    const normalize = (str) => {
      if (!str) return '';
      return String(str)
        .replace(/\r\n/g, '\n') // Standardize line endings (Win -> Unix)
        .replace(/\r/g, '\n')   // Standardize single \r
        .trim();                 // Remove leading/trailing whitespace
    };

    // Use built-in node modules for local execution
    const { execSync } = require('child_process');
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    
    // Run code locally for each test case
    for (const tc of testCases) {
      try {
        const tempDir = os.tmpdir();
        const id = require('uuid').v4().replace(/-/g, '');
        let runOutput = '';
        
        try {
          if (language === 'python') {
            const file = path.join(tempDir, `${id}.py`);
            fs.writeFileSync(file, solution_code);
            runOutput = execSync(`python "${file}"`, { input: String(tc.input), timeout: 5000, encoding: 'utf-8' });
          } else if (language === 'javascript') {
            const file = path.join(tempDir, `${id}.js`);
            fs.writeFileSync(file, solution_code);
            runOutput = execSync(`node "${file}"`, { input: String(tc.input), timeout: 5000, encoding: 'utf-8' });
          } else if (language === 'c' || language === 'c++') {
            const ext = language === 'c' ? 'c' : 'cpp';
            const compiler = language === 'c' ? 'gcc' : 'g++';
            const file = path.join(tempDir, `${id}.${ext}`);
            const exe = path.join(tempDir, `${id}.exe`);
            fs.writeFileSync(file, solution_code);
            execSync(`${compiler} "${file}" -o "${exe}"`, { timeout: 10000, encoding: 'utf-8' });
            runOutput = execSync(`"${exe}"`, { input: String(tc.input), timeout: 5000, encoding: 'utf-8' });
          } else if (language === 'java') {
            const file = path.join(tempDir, `Main_${id}.java`);
            const className = `Main_${id}`;
            const modifiedCode = solution_code.replace(/public\s+class\s+\w+/g, `public class ${className}`);
            fs.writeFileSync(file, modifiedCode);
            execSync(`javac "${file}"`, { timeout: 10000, encoding: 'utf-8' });
            runOutput = execSync(`java -cp "${tempDir}" ${className}`, { input: String(tc.input), timeout: 5000, encoding: 'utf-8' });
          } else {
            throw new Error('Language not supported locally');
          }
        } catch (compileOrRunErr) {
          results.push({
            input: tc.input,
            expected: tc.expected,
            got: compileOrRunErr.stdout || '',
            passed: false,
            error: compileOrRunErr.stderr ? compileOrRunErr.stderr.substring(0, 200) : compileOrRunErr.message
          });
          allPassed = false;
          continue;
        }

        const normalizedRunOutput = normalize(runOutput);
        const normalizedExpected = normalize(tc.expected);
        const passed = normalizedRunOutput === normalizedExpected;

        results.push({
          input: tc.input,
          expected: tc.expected,
          got: runOutput,
          passed,
          error: null
        });

        if (!passed) allPassed = false;
      } catch (execErr) {
        results.push({
          input: tc.input,
          expected: tc.expected,
          got: null,
          passed: false,
          error: 'System Error: ' + execErr.message
        });
        allPassed = false;
      }
    }

    // Update challenge record
    execute(
      'UPDATE coding_challenges SET solution_code = ?, passed = ? WHERE id = ?',
      [solution_code, allPassed ? 1 : 0, challenge_id]
    );

    // [MOD] Removed auto-rejection logic on failure to allow retries.
    // User status remains 'pending'.

    res.json({
      message: allPassed 
        ? 'All tests passed! Your result has been sent for admin review.' 
        : 'Some tests failed, but your result has been sent for admin review. The team will assess your code manually.',
      passed: allPassed,
      results
    });

  } catch (err) {
    console.error('[CHALLENGE] Submit error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
