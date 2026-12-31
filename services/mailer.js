// The one place that sends e-mail. No e-mail service has been chosen yet, so
// production cannot send, and everywhere else the message is printed in the
// terminal. To add a service, make production's transport send the message.
function printMessage({ to, subject, text }) {
  console.log(`\n--- E-mail to ${to}: ${subject}\n${text}\n---`);
}

let transport = process.env.NODE_ENV === "production" ? null : printMessage;

function canSendMail() {
  return transport !== null;
}

async function sendMail(message) {
  await transport(message);
}

// Tests use this to read messages, or to act as a site that cannot send.
function setTransport(newTransport) {
  transport = newTransport;
}

module.exports = { canSendMail, sendMail, setTransport };
