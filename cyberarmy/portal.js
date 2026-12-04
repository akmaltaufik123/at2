'use strict';
// Fail closed until the server API and launch configuration are deployed.
for (const form of document.querySelectorAll('form')) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    document.getElementById('message').textContent = 'Pendaftaran dan pembayaran belum dibuka.';
  });
}
