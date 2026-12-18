// Stub gateway. Swap charge() for Razorpay order/verify; keep the {ok,ref} shape.
const crypto = require('node:crypto');
async function charge({ amount, email }) {
  return { ok: true, ref: 'STUB-' + crypto.randomBytes(5).toString('hex').toUpperCase() };
}
module.exports = { charge };
