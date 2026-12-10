(() => {
  'use strict';
  const production = 'https://technetus-farm.vercel.app';
  const supports = () => window.isSecureContext && typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function' && typeof navigator.credentials?.create === 'function';
  const allowed = () => location.origin === production && supports();
  const auth = () => supabaseClient?.auth;
  const online = () => navigator.onLine;
  let challenge = null, conditional = null, settingsBusy = false;
  const problem = e => {
    if (e?.code === 'passkey_disabled') return 'Passkey sign-in is not enabled yet. Use your password.';
    if (e?.code === 'webauthn_challenge_expired') return 'The request expired. Try again.';
    if (e?.name === 'NotAllowedError' || e?.name === 'AbortError' ||
        ['ERROR_CEREMONY_ABORTED','ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY','ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'].includes(e?.code))
      return 'The device did not finish the passkey request. Try again or use your password.';
    return 'Could not complete the passkey request. Use your password or try again.';
  };
  const cancelConditional = () => {
    const request = conditional;
    conditional = null;
    request?.controller.abort();
  };

  async function offerOnEmail() {
    const api = auth()?.passkey;
    if (sessionUser || loginPending || !online() || !api) return;
    if (conditional && Date.now() < conditional.refreshAt) return;
    cancelConditional();
    const request = {controller:new AbortController(),refreshAt:Date.now()+240000};
    conditional = request;
    const current = () => conditional === request && !request.controller.signal.aborted && !sessionUser;
    let selected = false;
    const submit = document.querySelector('#loginForm button[type=submit]');
    try {
      const {data,error} = await api.startAuthentication();
      if (!current() || loginPending || error || !data?.challenge_id || !data?.options) return;
      if (data.options.rpId !== location.hostname) return;
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(data.options);
      const credential = await navigator.credentials.get({
        mediation:'conditional', publicKey, signal:request.controller.signal
      });
      if (!credential || !current() || loginPending) return;
      selected = true;
      loginPending = true;
      if (submit) submit.disabled = true;
      showAuthError('');
      const {data:verified,error:verificationError} = await api.verifyAuthentication({
        challengeId:data.challenge_id,credential:credential.toJSON()
      });
      if (!current()) {
        if (verified?.session) await auth().signOut({scope:'local'});
        return;
      }
      if (verificationError || !verified?.session || !verified?.user) {
        showAuthError(problem(verificationError));return;
      }
      try { await activateUser(verified.user,'passkey');resetSignInFields(); }
      catch (e) { showAuthError(e.message); }
    } catch (e) {
      if (current() && selected) showAuthError(problem(e));
    } finally {
      if (conditional === request) conditional = null;
      if (selected) {
        loginPending = false;
        if (submit) submit.disabled = false;
      }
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
      ? 'Next time, tap the email field and choose the sign-in option your device offers. Your password will still work.'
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
  window.technestusCancelPasskey = () => {cancelConditional();challenge?.abort();};
  window.technestusWirePasskeys = async () => {
    const settings = document.getElementById('erpPasskeySettings');
    const email = document.getElementById('erpSignInEmail');
    if (!allowed() || !auth()?.passkey) return;
    if (settings) settings.onclick = showSettings;
    if (!email || typeof window.PublicKeyCredential?.isConditionalMediationAvailable !== 'function' ||
        typeof window.PublicKeyCredential?.parseRequestOptionsFromJSON !== 'function') return;
    try {
      if (!await PublicKeyCredential.isConditionalMediationAvailable()) return;
    } catch {return;}
    email.setAttribute('autocomplete','username webauthn');
    const hint = document.getElementById('erpPasskeyHint');
    if (hint) hint.hidden = false;
    email.addEventListener('focus',offerOnEmail);
    email.addEventListener('click',offerOnEmail);
    void offerOnEmail();
  };
})();
