// Outbox mailer: writes to outbox table + logs. Add SMTP here later.
// Pass the transaction's q when calling inside tx().
async function send(q, to, subject, body) {
  await q('INSERT INTO outbox(to_email,subject,body) VALUES(?,?,?)').run(to, subject, body);
  console.log(`[mail] to=${to} subject=${subject}`);
}
module.exports = { send };
