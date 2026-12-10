(() => {
  'use strict';
  const production = 'https://technetus-farm.vercel.app';
  const sample = () => window.TECHNESTUS_PASSKEY_SAMPLE === true &&
    location.pathname.endsWith('/passkey-preview.html');
  const supports = () => window.isSecureContext && typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function' && typeof navigator.credentials?.create === 'function';
  const allowed = () => sample() || (location.origin === production && supports());
  const auth = () => supabaseClient?.auth;
  const online = () => sample() || navigator.onLine;
  let challenge = null, settingsBusy = false;
  const problem = e => {
    if (e?.code === 'passkey_disabled') return 'Passkey sign-in is not enabled yet. Use your password.';
    if (e?.code === 'webauthn_challenge_expired') return 'The request expired. Try again.';
    if (e?.name === 'NotAllowedError' || e?.name === 'AbortError' ||
        ['ERROR_CEREMONY_ABORTED','ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY','ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'].includes(e?.code))
      return 'The device did not finish the passkey request. Try again or use your password.';
    return 'Could not complete the passkey request. Use your password or try again.';
  };
  async function signIn() {
    if (!allowed() || loginPending || sessionUser || !auth()?.signInWithPasskey) return;
    showAuthError('');
    if (!online()) return showAuthError('Connect to the internet to sign in.');
    const button = document.getElementById('erpPasskeyLogin');
    const submit = document.querySelector('#loginForm button[type=submit]');
    const request = new AbortController();
    challenge = request;
    loginPending = true;
    button.disabled = true;
    if (submit) submit.disabled = true;
    button.textContent = 'Waiting for your device…';
    resetSignInFields();
    try {
      const {data,error} = await auth().signInWithPasskey({options:{signal:request.signal}});
      if (request.signal.aborted) {
        if (data?.session) await auth().signOut({scope:'local'});
        return;
      }
      if (error || !data?.user || !data?.session) throw error || new Error('Missing session');
      try { await activateUser(data.user,'passkey'); }
      catch (e) { showAuthError(e.message); }
    } catch (e) {
      if (!request.signal.aborted) showAuthError(problem(e));
    } finally {
      if (challenge === request) challenge = null;
      loginPending = false;
      button.disabled = false;
      if (submit) submit.disabled = false;
      button.textContent = 'Sign in with a passkey';
    }
  }

  function showSettings() {
    if (!allowed() || !sessionUser || userProfile?.active !== true || !auth()?.passkey) return;
    const owner = sessionUser.id;
    openModal('Passkeys', '<section id="erpPasskeyPanel"><p>Only add a passkey on a device you trust. Your phone verifies your fingerprint or screen lock; the ERP does not receive your fingerprint.</p>'+
      '<p id="erpPasskeySetupNote"></p><div class="toolbar"><button type="button" id="erpPasskeyAdd">Add a passkey</button></div>'+
      '<p id="erpPasskeyStatus" role="status"></p><ul id="erpPasskeyList"></ul></section>');
    const panel = document.getElementById('erpPasskeyPanel'), list = panel.querySelector('ul');
    const status = panel.querySelector('[role=status]'), add = panel.querySelector('#erpPasskeyAdd');
    const current = () => owner === sessionUser?.id && panel.isConnected && document.getElementById('modal')?.classList.contains('show');
    const passwordSession = () => signInMethod === 'password';
    add.hidden = !passwordSession();
    panel.querySelector('#erpPasskeySetupNote').textContent = passwordSession()
      ? 'Next time, tap “Sign in with a passkey.” Your password will still work.'
      : 'To add a passkey, sign out and sign back in using your ERP password first.';
    const busy = value => {
      settingsBusy = value;
      if (current()) panel.querySelectorAll('button').forEach(button => {button.disabled = value;});
    };
    async function listKeys() {
      if (!current()) return;
      list.replaceChildren();
      if (!online()) {status.textContent = 'Connect to the internet to manage passkeys.';return;}
      try {
        const {data,error} = await auth().passkey.list();
        if (!current()) return;
        if (error || !Array.isArray(data)) throw error || new Error('Passkey list unavailable');
        if (!data.length) {list.textContent = 'No passkeys set up.';return;}
        for (const [index,key] of data.entries()) {
          if (typeof key.id !== 'string' || !key.id) continue;
          const row = document.createElement('li');
          const label = document.createElement('span');
          label.textContent = (key.friendly_name || 'Passkey '+(index+1))+' ';
          const remove = document.createElement('button');
          remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remove';
          remove.setAttribute('aria-label','Remove '+label.textContent.trim());
          remove.disabled = settingsBusy;
          remove.onclick = async () => {
            if (!current() || settingsBusy || !online() || !confirm('Remove this passkey from your ERP account? Your password will still work.')) return;
            busy(true);
            try {
              const {error} = await auth().passkey.delete({passkeyId:key.id});
              if (error) throw error;
              if (current()) {status.textContent = 'Passkey removed.';await listKeys();}
            } catch (e) {if (current()) status.textContent = problem(e);}
            finally {busy(false);}
          };
          row.append(label,remove);
          list.append(row);
        }
      } catch (e) {if (current()) status.textContent = problem(e);}
    }
    add.onclick = async () => {
      if (!current() || settingsBusy || !passwordSession() || !auth()?.registerPasskey) return;
      if (!online()) {status.textContent = 'Connect to the internet to set up a passkey.';return;}
      const request = new AbortController();
      challenge = request;
      busy(true);status.textContent = 'Waiting for your device…';
      try {
        const {data,error} = await auth().registerPasskey({options:{signal:request.signal}});
        if (error || !data) throw error || new Error('Passkey not saved');
        if (current()) {status.textContent = 'Passkey added. You can use it the next time you sign in.';await listKeys();}
      } catch (e) {if (current() && !request.signal.aborted) status.textContent = problem(e);}
      finally {if (challenge === request) challenge = null;busy(false);}
    };
    void listKeys();
  }

  window.technestusPasskeyAllowed = allowed;
  window.technestusCancelPasskey = () => challenge?.abort();
  window.technestusWirePasskeys = () => {
    const button = document.getElementById('erpPasskeyLogin');
    const settings = document.getElementById('erpPasskeySettings');
    if (!button || !allowed() || !auth()?.signInWithPasskey) return;
    button.hidden = false;
    const hint = document.getElementById('erpPasskeyHint');
    if (hint) hint.hidden = false;
    button.onclick = signIn;
    if (settings) settings.onclick = showSettings;
  };
})();
