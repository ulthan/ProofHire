/* =============================================
   PAYMENT ROUTES — Stripe Integration & Billing
   ============================================= */

const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY || 'sk_test_dummy');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const { queryAll, queryOne, execute } = require('../database');

const router = Router();

/* ─────────────────────────────────────────────
   POST /api/payment
   Body: { hire_id, amount, payment_method_id }
   ───────────────────────────────────────────── */
router.post('/', async (req, res) => {
  try {
    const { hire_id, amount, payment_method_id } = req.body;

    if (!hire_id || !amount || !payment_method_id) {
      return res.status(400).json({ error: 'hire_id, amount, and payment_method_id are required' });
    }

    // Validate hire exists and get details
    const hire = queryOne(`
      SELECT h.*, p.client_id, pr.skill_required
      FROM hires h
      JOIN projects p ON h.project_id = p.id
      WHERE h.id = ?
    `, [hire_id]);

    if (!hire) {
      return res.status(404).json({ error: 'Hire not found' });
    }

    if (hire.status !== 'accepted') {
      return res.status(400).json({ error: 'Hire must be accepted before payment' });
    }

    // Create Stripe payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: 'usd',
      payment_method: payment_method_id,
      confirm: true,
      automatic_payment_methods: { enabled: false },
    });

    if (paymentIntent.status !== 'succeeded') {
      return res.status(400).json({ error: 'Payment failed' });
    }

    // Generate bill PDF
    const billUrl = await generateBill(hire, amount);

    // Create payment record
    const paymentId = uuidv4();
    execute(
      `INSERT INTO payments (id, hire_id, provider_id, seeker_id, amount, status, bill_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [paymentId, hire_id, hire.client_id, hire.worker_id, amount, 'completed', billUrl]
    );

    // Update hire status
    execute('UPDATE hires SET status = ?, bill_url = ? WHERE id = ?', ['completed', billUrl, hire_id]);

    const payment = queryOne('SELECT * FROM payments WHERE id = ?', [paymentId]);

    res.status(201).json({
      message: 'Payment processed successfully',
      payment,
      bill_url: billUrl
    });

  } catch (err) {
    console.error('[PAYMENT] Process error:', err.message);
    res.status(500).json({ error: 'Payment processing failed' });
  }
});

/* ─────────────────────────────────────────────
   GET /api/payment/:hire_id
   ───────────────────────────────────────────── */
router.get('/:hire_id', (req, res) => {
  try {
    const payment = queryOne(
      `SELECT p.*, h.status as hire_status, pr.skill_required
       FROM payments p
       JOIN hires h ON p.hire_id = h.id
       JOIN projects pr ON h.project_id = pr.id
       WHERE p.hire_id = ?`,
      [req.params.hire_id]
    );

    if (!payment) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    res.json({ payment });

  } catch (err) {
    console.error('[PAYMENT] Fetch error:', err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Helper function to generate bill PDF
async function generateBill(hire, amount) {
  const billsDir = path.join(__dirname, '..', 'bills');
  if (!fs.existsSync(billsDir)) {
    fs.mkdirSync(billsDir, { recursive: true });
  }

  const billId = uuidv4();
  const billPath = path.join(billsDir, `${billId}.pdf`);

  const doc = new PDFDocument();
  doc.pipe(fs.createWriteStream(billPath));

  // Bill header
  doc.fontSize(20).text('ProofHire Payment Receipt', { align: 'center' });
  doc.moveDown();

  // Bill details
  doc.fontSize(12);
  doc.text(`Bill ID: ${billId}`);
  doc.text(`Date: ${new Date().toLocaleDateString()}`);
  doc.text(`Hire ID: ${hire.id}`);
  doc.text(`Project: ${hire.skill_required}`);
  doc.moveDown();

  // Payment details
  doc.text('Payment Details:');
  doc.text(`Amount: $${amount.toFixed(2)}`);
  doc.text(`Status: Completed`);
  doc.moveDown();

  // Footer
  doc.fontSize(10).text('Thank you for using ProofHire!', { align: 'center' });

  doc.end();

  return `/bills/${billId}.pdf`;
}

module.exports = router;