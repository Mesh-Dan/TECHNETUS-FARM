window.technestusWirePasskeys();
document.getElementById('loginForm').onsubmit = e => {
  e.preventDefault();if (!loginPending) {showAuthError('');void activateUser(demoUser,'password');}
};
document.getElementById('demoSignout').onclick = () => {
  window.technestusCancelPasskey();
  sessionUser = userProfile = signInMethod = null;
  document.getElementById('modal').classList.remove('show');
  document.getElementById('authGate').hidden = false;
  document.getElementById('demoAccount').hidden = true;
  showAuthError('');
};
