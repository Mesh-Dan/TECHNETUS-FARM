
/* TECHNESTUS FARM ERP
   Supabase Authentication and Startup
*/

let supabaseClient = null;
let sessionUser = null;
let userProfile = null;
let loginPending = false;
let signInMethod = null;

const MODULES = [
  "dashboard",
  "incubators",
  "eggs",
  "hatches",
  "brooding",
  "birds",
  "mortality",
  "customers",
  "sales",
  "expenses",
  "investors",
  "investments",
  "repayments",
  "invoices",
  "receipts",
  "reports",
  "accounting",
  "journals",
  "payables",
  "analytics",
  "settings",
  "users"
];

function cacheKey() {
  return "technestus_erp_v2";
}

const FARM_GROUPS = {
  incubators:'farm', eggs:'farm', hatches:'farm', brooding:'farm', birds:'farm', mortality:'farm',
  sales:'sales', customers:'sales', invoices:'sales', receipts:'sales',
  investors:'investors', investments:'investors', repayments:'investors',
  journals:'accounting', payables:'accounting', expenses:'accounting'
};
const FARM_MODULES = Object.keys(FARM_GROUPS);
function canView(module) {
  if (!sessionUser || userProfile?.active !== true) return false;
  if (module === 'users') return userProfile.role === 'super_admin';
  if (userProfile.role === 'super_admin') return true;
  const perms = userProfile.permissions;
  if (FARM_GROUPS[module]) return Array.isArray(perms) ? perms.includes(module) : perms?.[FARM_GROUPS[module]]?.read === true;
  if (module === 'dashboard') return true;
  if (module === 'settings') return false;
  if (['reports','accounting','analytics'].includes(module))
    return Array.isArray(perms) ? perms.includes(module) : perms?.accounting?.read === true;
  return false;
}
function canWrite(module) {
  if (!canView(module)) return false;
  if (module === 'settings') return userProfile.role === 'super_admin';
  if (!FARM_GROUPS[module] || !farmSnapshot || farmNeedsReview || farmBusy || farmReading || !navigator.onLine) return false;
  if (userProfile.role === 'super_admin') return true;
  if (Array.isArray(userProfile.permissions)) return userProfile.write_permissions?.includes(module) === true;
  return userProfile.permissions?.[FARM_GROUPS[module]]?.write === true;
}

function showAuthError(message) {
  const element = document.getElementById("authError");

  if (element) {
    element.textContent = message || "";
  }
}

function setCloudStatus(message) {
  const element = document.getElementById("cloudStatus");

  if (element) {
    element.textContent = message;
  }
}

function showLogin() {
  const credit = document.getElementById("erp-dova-credit");
  if (credit) credit.hidden = true;
  const gate = document.getElementById("authGate");

  if (gate) {
    gate.style.display = "flex";
  }
}

function hideLogin() {
  const credit = document.getElementById("erp-dova-credit");
  if (credit) credit.hidden = false;
  const gate = document.getElementById("authGate");

  if (gate) {
    gate.style.display = "none";
  }
}

function resetSignInFields() {
  const form = document.getElementById("loginForm");
  if (!form) return;
  form.reset();
  for (const field of [form.elements.email, form.elements.password]) {
    if (!field) continue;
    field.value = "";
    field.readOnly = true;
    // Start blank even on password managers that ignore autocomplete until focus.
    if (document.activeElement === field) field.blur();
  }
}

function wireSignInForm() {
  const form = document.getElementById("loginForm");
  if (!form || form.dataset.manualSignIn) return;
  form.dataset.manualSignIn = "true";
  for (const field of [form.elements.email, form.elements.password]) {
    const enableEntry = () => {
      if (field.readOnly) {
        field.value = "";
        field.readOnly = false;
      }
    };
    field.addEventListener("pointerdown", enableEntry);
    field.addEventListener("focus", enableEntry);
  }
  resetSignInFields();
}

function forgetLegacyLogin(url) {
  const ref = new URL(url).hostname.split(".")[0];
  const key = "sb-" + ref + "-auth-token";
  // Remove only this project's previous GoTrue credentials, never farm data.
  try {
    for (const suffix of ["", "-code-verifier", "-user"]) window.localStorage.removeItem(key + suffix);
  } catch { /* Storage may be unavailable; the current client does not use it. */ }
}

async function init() {
  wireSignInForm();
  showLogin();
  try {
    const config = window.TECHNESTUS_CONFIG;
    if (!config?.supabaseUrl || !config?.supabaseKey) throw new Error("Supabase URL or publishable key is missing.");
    if (!window.supabase?.createClient) throw new Error("Supabase JavaScript library is not loaded.");

    forgetLegacyLogin(config.supabaseUrl);
    supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
      auth: {
        persistSession: false,
        detectSessionInUrl: false,
        autoRefreshToken: true,
        ...(window.technestusPasskeyAllowed?.() ? {experimental:{passkey:true}} : {})
      }
    });
    // There is intentionally no getUser/getSession on startup. A fresh page
    // always waits for a manual sign-in, while the current page can stay usable.
    setCloudStatus("Sign-in required");
    window.technestusWirePasskeys?.();
  } catch (error) {
    setCloudStatus("Connection error");
    showAuthError(error.message);
  }
}

// Do not restore a signed-in ERP from the back/forward cache.
window.addEventListener("pagehide", event => {
  if (event.persisted) {
    window.technestusCancelPasskey?.();
    resetSignInFields();
    showLogin();
  }
});
window.addEventListener("pageshow", event => {
  if (event.persisted) window.location.reload();
});

async function login(event) {
  event.preventDefault();
  if (loginPending || sessionUser) return;
  showAuthError("");

  if (!supabaseClient) {
    showAuthError(
      "Supabase is not connected. Check cloud-config.js."
    );
    return;
  }

  const form = event.target;
  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;
  if (!email || !password || form.elements.email.readOnly || form.elements.password.readOnly) {
    showAuthError("Enter your own email and password to sign in.");
    return;
  }

  const button = form.querySelector(
    'button[type="submit"]'
  );

  window.technestusCancelPasskey?.();
  loginPending = true;
  button.disabled = true;
  button.textContent = "Signing in...";
  form.elements.password.value = "";

  try {
    const { data, error } =
      await supabaseClient.auth.signInWithPassword({
        email,
        password
      });

    if (error) throw error;

    if (!data.user) {
      throw new Error("Login was not successful.");
    }

    await activateUser(data.user, "password");
    resetSignInFields();

  } catch (error) {
    showAuthError(error.message);
  } finally {
    loginPending = false;
    button.disabled = false;
    button.textContent = "Sign in";
  }
}

async function activateUser(user, method = null) {
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role, permissions, write_permissions, active")
    .eq("id", user.id)
    .single();

  if (error || !data) {
    await supabaseClient.auth.signOut({scope:"local"});

    throw new Error(
      "Your account has no ERP profile. " +
      "Ask the Super Admin to configure it."
    );
  }

  if (!data.active) {
    await supabaseClient.auth.signOut({scope:"local"});

    throw new Error("Your account is disabled.");
  }

  resetFarmRecords();
  userProfile = data;
  sessionUser = user;
  signInMethod = method;
  const passkeySettings = document.getElementById("erpPasskeySettings");
  if (passkeySettings) passkeySettings.hidden = !window.technestusPasskeyAllowed?.();
  page = 'dashboard';

  hideLogin();
  setCloudStatus("Connected as " + data.role);

  await refreshFarmRecords(true);
  if (sessionUser?.id === user.id) { render(); farmTimer = setInterval(() => refreshFarmRecords(false), 12000); }
}

async function logout() {
  window.technestusCancelPasskey?.();
  signInMethod = null;
  const passkeySettings = document.getElementById("erpPasskeySettings");
  if (passkeySettings) passkeySettings.hidden = true;
  window.technestusResetChat?.();
  window.technestusResetForecast?.();
  window.technestusResetHatchOrders?.();
  window.technestusResetLayers?.();
  window.technestusResetFarmStock?.();
  window.technestusResetBatchSales?.();
  window.technestusResetBatchBudget?.();
  sessionUser = null;
  userProfile = null;
  resetFarmRecords();
  closeModal();
  const main = document.getElementById('main');
  if (main) main.replaceChildren();
  const navEl = document.getElementById('nav');
  if (navEl) navEl.replaceChildren();
  resetSignInFields();
  showAuthError("");
  showLogin();
  setCloudStatus("Signed out");
  loginPending = true;
  try {
    if (supabaseClient) await supabaseClient.auth.signOut({scope:"local"});
  } finally {
    loginPending = false;
  }
}

async function changePassword() {
  if (!supabaseClient || !sessionUser) return;

  const password = prompt(
    "Enter your new password (at least 12 characters):"
  );

  if (!password) return;

  if (password.length < 12) {
    alert("Password must contain at least 12 characters.");
    return;
  }

  const { error } =
    await supabaseClient.auth.updateUser({
      password
    });

  if (error) {
    alert(error.message);
  } else {
    alert("Password updated successfully.");
  }
}

const STAFF_GROUPS = [
  ['farm','Farm operations'],['sales','Sales and customers'],
  ['accounting','Accounting and expenses'],['investors','Investors and repayments']
];
function canManageStaff() { return !!sessionUser && userProfile?.role === 'super_admin' && userProfile?.active === true; }

async function submitStaffAction(body) {
  if (!canManageStaff()) throw new Error('Only the Super Admin can manage staff.');
  const {data,error} = await supabaseClient.auth.getSession();
  if (error || !data?.session?.access_token) throw new Error('Sign in again before managing staff.');
  const cfg = window.TECHNESTUS_CONFIG;
  const res = await fetch(new URL('/functions/v1/manage-users', cfg.supabaseUrl), {
    method:'POST',
    headers:{ Authorization:'Bearer '+data.session.access_token, apikey:cfg.supabaseKey, 'Content-Type':'application/json' },
    body:JSON.stringify(body)
  });
  let result;
  try { result = await res.json(); } catch { throw new Error('Supabase did not return a response for this request.'); }
  if (!res.ok || !result || result.error || !(result.created === true || result.updated === true))
    throw new Error(result?.error || result?.message || 'Supabase did not confirm this change.');
  return result;
}

function staffPermissionFields(perms={}) {
  return STAFF_GROUPS.map(([k,label])=>`<div class="field"><strong>${label}</strong>
    <label><input style="width:auto" type="checkbox" name="${k}_read" ${perms?.[k]?.read===true?'checked':''}> View</label>
    <label><input style="width:auto" type="checkbox" name="${k}_write" ${perms?.[k]?.write===true?'checked':''}> Edit</label></div>`).join('');
}
function readStaffPermissions(form) {
  return Object.fromEntries(STAFF_GROUPS.map(([k])=>{
    const write = form.elements[k+'_write'].checked;
    return [k,{read:write||form.elements[k+'_read'].checked,write}];
  }));
}
function wireStaffControls(form, controls) {
  for (const [key] of STAFF_GROUPS) {
    const read = form.elements[key+'_read'], write = form.elements[key+'_write'];
    write.addEventListener('change',()=>{if(write.checked)read.checked=true;});
    read.addEventListener('change',()=>{if(!read.checked)write.checked=false;});
    controls.push(read,write);
  }
}
function usersPage(element) {
  if (!canManageStaff()) { element.textContent = 'Access denied.'; return; }
  element.innerHTML = `<div class="head"><div><h2>Users &amp; Permissions</h2>
      <p class="muted">Only the Super Admin can add staff or change access.</p></div></div>
    <div class="panel"><h3>Create employee login</h3>
      <p>Give each person their own login. Share the temporary password privately and ask them to set their own using Change password. No email is sent automatically.</p>
      <form id="staffCreate" autocomplete="off"><div class="fields">
        <div class="field"><label for="staffName">Full name</label><input id="staffName" name="full_name" maxlength="120" required></div>
        <div class="field"><label for="staffEmail">Email</label><input id="staffEmail" name="email" type="email" maxlength="254" required></div>
        <div class="field"><label for="staffPassword">Temporary password (at least 12 characters)</label><input id="staffPassword" name="password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></div>
        ${staffPermissionFields()}
      </div><div class="toolbar"><button type="submit">Create employee</button></div>
      <p role="status" id="staffCreateStatus"></p></form>
    </div><div class="panel"><h3>Existing employee access</h3>
      <p>View and Edit apply to farm records. All active ERP users can use team chat. Only administrators can post announcements.</p>
      <div id="staffList" aria-live="polite">Loading employees…</div></div>`;
  const form = element.querySelector('#staffCreate');
  wireStaffControls(form,[]);
  const status = element.querySelector('#staffCreateStatus');
  const list = element.querySelector('#staffList');
  const callerId = sessionUser.id;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (!canManageStaff() || sessionUser.id!==callerId || form.dataset.busy) return;
    const button = form.querySelector('button[type=submit]');
    const body = {action:'create',role:'employee',full_name:form.elements.full_name.value.trim(),email:form.elements.email.value.trim(),password:form.elements.password.value,permissions:readStaffPermissions(form)};
    if (!body.full_name || !body.email || body.password.length<12) { status.textContent='Enter a name, email and temporary password of at least 12 characters.'; return; }
    form.dataset.busy='yes'; button.disabled=true; status.textContent='Creating employee…';
    try {
      await submitStaffAction(body);
      form.reset();
      status.textContent='Employee account created. Have them sign in with their email and temporary password.';
      if (canManageStaff() && sessionUser.id===callerId && element.contains(list)) await listStaffAccounts(list,callerId);
    } catch(err) { status.textContent=String(err.message||'Could not create the employee.'); }
    finally { body.password=''; form.elements.password.value=''; delete form.dataset.busy; button.disabled=false; }
  });
  void listStaffAccounts(list,callerId);
}

async function listStaffAccounts(list,callerId) {
  try {
    const {data,error} = await supabaseClient.from('profiles')
      .select('id,full_name,email,active,permissions').eq('role','employee').order('full_name');
    if (!canManageStaff() || sessionUser.id!==callerId || !list.isConnected) return;
    if (error) throw error;
    list.replaceChildren();
    if (!data?.length) {list.textContent='No employee accounts yet.';return;}
    for (const record of data) {
      const box=document.createElement('details');
      const title=document.createElement('summary');
      title.textContent=(record.full_name||'Employee')+' ('+record.email+')'+(record.active?'':' · inactive');
      const form=document.createElement('form');
      form.innerHTML=`<div class="fields">${staffPermissionFields(record.permissions)}
        <label><input type="checkbox" name="active" style="width:auto" ${record.active?'checked':''}> Active login</label></div>
        <button type="submit">Save access</button><p role="status"></p>`;
      wireStaffControls(form,[]);
      form.addEventListener('submit',async(event)=>{
        event.preventDefault();
        if (!canManageStaff() || sessionUser.id!==callerId || form.dataset.busy) return;
        const button=form.querySelector('button[type=submit]'), status=form.querySelector('[role=status]');
        const active=form.elements.active.checked;
        form.dataset.busy='yes';button.disabled=true;status.textContent='Saving access…';
        try {
          await submitStaffAction({action:'update',id:record.id,active,permissions:readStaffPermissions(form)});
          title.textContent=(record.full_name||'Employee')+' ('+record.email+')'+(active?'':' · inactive');
          status.textContent='Employee access updated.';
        } catch(err) {status.textContent=String(err.message||'Could not save access.');}
        finally {delete form.dataset.busy;button.disabled=false;}
      });
      box.append(title,form);list.append(box);
    }
  } catch { if (canManageStaff() && sessionUser.id===callerId) list.textContent='Could not load employees. Reopen Users & Permissions to try again.'; }
}

let farmSnapshot = null;
let farmVersions = new Map();
let farmTimer = null;
let farmEpoch = 0;
let farmBusy = false;
let farmReading = false;
let farmNeedsReview = false;

function resetFarmRecords() {
  if (farmTimer) clearInterval(farmTimer);
  farmTimer = null;
  farmEpoch++;
  farmSnapshot = null;
  farmVersions = new Map();
  farmBusy = false;
  farmReading = false;
  farmNeedsReview = false;
  db = emptyFarm();
}
function farmRowKey(module,id) { return module + ':' + id; }
function farmCanonical(value) {
  if (Array.isArray(value)) return value.map(farmCanonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,farmCanonical(value[k])]));
  return value;
}
function farmSame(a,b) { return JSON.stringify(farmCanonical(a)) === JSON.stringify(farmCanonical(b)); }
function farmComparable(module,row) {
  if (module !== 'investments') return row;
  const { outstanding, status, ...stored } = row;
  return stored;
}

async function readFarmSnapshot() {
  const next = emptyFarm();
  const versions = new Map();
  const modules = FARM_MODULES.filter(canView);
  if (!modules.length) return {next,versions};
  const chunk = 500;
  for (let offset=0;;offset+=chunk) {
    const {data,error} = await supabaseClient.from('app_records')
      .select('module,record_id,payload,version').eq('deleted',false).in('module',modules)
      .order('module').order('record_id').range(offset,offset+chunk-1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Unexpected cloud response');
    for (const row of data) {
      if (!Object.hasOwn(FARM_GROUPS,row.module) || !canView(row.module)) continue;
      const id = Number(row.record_id);
      const version = Number(row.version);
      if (!Number.isSafeInteger(id) || id <= 0 || String(id)!==row.record_id ||
          !Number.isSafeInteger(version) || version <= 0 || !row.payload ||
          typeof row.payload !== 'object' || Array.isArray(row.payload)) {
        throw new Error('A shared record has an unsupported format.');
      }
      const key = farmRowKey(row.module,id);
      if (versions.has(key)) throw new Error('Shared records changed during refresh; please try again.');
      next[row.module].push({...row.payload,id});
      versions.set(key,version);
    }
    if (data.length < chunk) break;
  }
  return {next,versions};
}
function adoptFarmSnapshot({next,versions}) {
  db = next;
  recalculate();
  farmSnapshot = structuredClone(db);
  farmVersions = versions;
  farmNeedsReview = false;
}

async function refreshFarmRecords(force=false) {
  if (!sessionUser || !supabaseClient || farmBusy || farmReading ||
      (!force && (document.hidden || document.getElementById('modal')?.classList.contains('show')))) return false;
  if (!navigator.onLine) { setCloudStatus('Offline: connect to load or save farm records'); return false; }
  const epoch = farmEpoch;
  farmReading = true;
  if (!farmSnapshot) setCloudStatus('Loading shared farm records…');
  try {
    const next = await readFarmSnapshot();
    if (farmEpoch !== epoch || !sessionUser) return false;
    const previous = farmSnapshot;
    adoptFarmSnapshot(next);
    const changed = !previous || !farmSame(previous,db);
    setCloudStatus('Shared farm records connected');
    if (changed && !['communication','users','cash-forecast','hatch-orders','batch-sales','batch-budget'].includes(page)) render();
    return true;
  } catch {
    if (farmEpoch === epoch) setCloudStatus(farmSnapshot ? 'Could not refresh; showing last loaded records' : 'Shared records unavailable; no records loaded');
    return false;
  } finally {
    if (farmEpoch === epoch) farmReading = false;
  }
}

async function queueDiff() {
  if (!sessionUser || !farmSnapshot || farmNeedsReview || farmBusy || farmReading || !navigator.onLine) {
    if (farmSnapshot && !farmBusy) db = structuredClone(farmSnapshot);
    alert('Not saved. Connect and refresh shared records, then try again.');
    return false;
  }
  const changes = [];
  for (const module of FARM_MODULES) {
    const before = new Map(farmSnapshot[module].map(r=>[r.id,r]));
    const after = new Map(db[module].map(r=>[r.id,r]));
    for (const [id,row] of after) {
      if (!before.has(id) || !farmSame(farmComparable(module,row),farmComparable(module,before.get(id))))
        changes.push({module,id,row,deleted:false});
    }
    for (const [id] of before) if (!after.has(id)) changes.push({module,id,row:null,deleted:true});
  }
  if (!changes.length) return true;
  if (changes.length !== 1 || !canWrite(changes[0].module)) {
    db = structuredClone(farmSnapshot);
    alert('No changes were saved. Save one authorized record at a time.');
    return false;
  }
  const c = changes[0];
  const previous = farmSnapshot[c.module].find(r=>String(r.id)===String(c.id));
  if (!c.deleted && window.TechnestusDuplicates && !window.TechnestusDuplicates.confirmSave(farmSnapshot,c.module,c.row,previous,confirm)) {
    db = structuredClone(farmSnapshot);
    setCloudStatus('Not saved: review the matching record');
    return false;
  }
  const key = farmRowKey(c.module,c.id);
  const epoch = farmEpoch;
  const prior = farmVersions.get(key) ?? null;
  farmBusy = true;
  setCloudStatus('Saving shared record…');
  try {
    const {data,error} = await supabaseClient.rpc('apply_record_change',{
      p_module:c.module,p_record_id:String(c.id),p_payload:c.row,p_deleted:c.deleted,p_expected_version:prior
    });
    if (farmEpoch !== epoch || !sessionUser) return false;
    if (error?.message?.startsWith('Duplicate check: ') || error?.message?.startsWith('Sale links: ')) {
      db = structuredClone(farmSnapshot);
      setCloudStatus('Not saved: duplicate check');
      alert(error.message.replace(/^(Duplicate check|Sale links): /,''));
      return false;
    }
    if (error && ['This month is closed','A supplier payment in a closed month','This supplier bill includes','This invoice link would','Use a valid posting date'].some(prefix=>error.message?.startsWith(prefix))) {
      db = structuredClone(farmSnapshot);
      setCloudStatus('Not saved: closed period');
      alert(error.message);
      return false;
    }
    if (error || data?.status !== 'ok' || !Number.isSafeInteger(Number(data.version))) {
      if (!error && data?.status === 'conflict') {
        db = structuredClone(farmSnapshot);
        setCloudStatus('Another device changed this record');
        alert('Another device changed this record. Your copy was not saved. Close this form, refresh, and review the latest record before editing again.');
        farmNeedsReview = true;
        return false;
      }
      throw new Error('Save was not confirmed');
    }
    if (typeof ERP_AUTO_BATCH_NUMBERS!=='undefined' && ERP_AUTO_BATCH_NUMBERS && !prior && !c.deleted && ['eggs','hatches','brooding','birds'].includes(c.module)) {
      // The number is assigned in the database at commit, never predicted on the device.
      try {
        const result = await supabaseClient.from('app_records').select('payload,version')
          .eq('module',c.module).eq('record_id',String(c.id)).eq('deleted',false).single();
        if (farmEpoch !== epoch || !sessionUser) return false;
        if (result.error || !result.data?.payload?.batch ||
            !Number.isSafeInteger(Number(result.data.version)) || Number(result.data.version)<Number(data.version))
          throw Error('Number not loaded');
        const index=db[c.module].findIndex(r=>r.id===c.id);
        if(index<0)throw Error('Record not loaded');
        db[c.module][index]={...result.data.payload,id:c.id};
        farmVersions.set(key,Number(result.data.version));
      } catch {
        if (farmEpoch !== epoch || !sessionUser) return false;
        farmVersions.set(key,Number(data.version));
        farmSnapshot = structuredClone(db);
        farmNeedsReview = true;
        setCloudStatus('Saved. Refresh to load the assigned batch number.');
        return true;
      }
    } else if (c.deleted) farmVersions.delete(key); else farmVersions.set(key,Number(data.version));
    farmSnapshot = structuredClone(db);
    setCloudStatus('Saved to shared farm records');
    return true;
  } catch {
    if (farmEpoch === epoch) {
      db = structuredClone(farmSnapshot);
      farmNeedsReview = true;
      setCloudStatus('Save not confirmed: refresh to check');
      alert('The cloud did not confirm this save. Refresh and check whether the record is already there before entering it again.');
    }
    return false;
  } finally {
    if (farmEpoch === epoch) farmBusy = false;
  }
}
window.addEventListener('online',()=>refreshFarmRecords(false));
window.addEventListener('offline',()=>{if(sessionUser)setCloudStatus('Offline: saves are unavailable')});
