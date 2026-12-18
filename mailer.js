// Outbox mailer: writes to outbox table + logs. Add SMTP here later.
const db = require('./db');
const ins = db.prepare('INSERT INTO outbox(to_email,subject,body) VALUES(?,?,?)');
function send(to, subject, body) {
  ins.run(to, subject, body);
  console.log(`[mail] to=${to} subject=${subject}`);
}
module.exports = { send };
