
/* TECHNESTUS FARM ERP
   Supabase Authentication and Startup
*/

let supabaseClient = null;
let sessionUser = null;
let userProfile = null;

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
  const gate = document.getElementById("authGate");

  if (gate) {
    gate.style.display = "flex";
  }
}

function hideLogin() {
  const gate = document.getElementById("authGate");

  if (gate) {
    gate.style.display = "none";
  }
}

async function init() {
  try {
    const config = window.TECHNESTUS_CONFIG;

    if (!config?.supabaseUrl || !config?.supabaseKey) {
      throw new Error(
        "Supabase URL or publishable key is missing."
      );
    }

    if (!window.supabase?.createClient) {
      throw new Error(
        "Supabase JavaScript library is not loaded."
      );
    }

    supabaseClient = window.supabase.createClient(
      config.supabaseUrl,
      config.supabaseKey
    );

    setCloudStatus("Supabase configured");

    const { data, error } =
      await supabaseClient.auth.getUser();

    if (error || !data?.user) {
      showLogin();
      return;
    }

    await activateUser(data.user);

  } catch (error) {
    console.error("ERP startup error:", error);

    setCloudStatus("Connection error");
    showAuthError(error.message);
    showLogin();
  }
}

async function login(event) {
  event.preventDefault();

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

  const button = form.querySelector(
    'button[type="submit"]'
  );

  button.disabled = true;
  button.textContent = "Signing in...";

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

    await activateUser(data.user);

  } catch (error) {
    console.error("Login error:", error);
    showAuthError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Sign in";
  }
}

async function activateUser(user) {
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("id, role, permissions, write_permissions, active")
    .eq("id", user.id)
    .single();

  if (error || !data) {
    await supabaseClient.auth.signOut();

    throw new Error(
      "Your account has no ERP profile. " +
      "Ask the Super Admin to configure it."
    );
  }

  if (!data.active) {
    await supabaseClient.auth.signOut();

    throw new Error("Your account is disabled.");
  }

  resetFarmRecords();
  userProfile = data;
  sessionUser = user;
  page = 'dashboard';

  hideLogin();
  setCloudStatus("Connected as " + data.role);

  await refreshFarmRecords(true);
  if (sessionUser?.id === user.id) { render(); farmTimer = setInterval(() => refreshFarmRecords(false), 12000); }
}

async function logout() {
  sessionUser = null;
  userProfile = null;
  resetFarmRecords();
  closeModal();
  const main = document.getElementById('main');
  if (main) main.replaceChildren();
  const navEl = document.getElementById('nav');
  if (navEl) navEl.replaceChildren();
  showLogin();
  setCloudStatus("Signed out");
  if (supabaseClient) await supabaseClient.auth.signOut();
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

function usersPage(element) {
  if (userProfile?.role !== "super_admin") {
    element.textContent = "Access denied.";
    return;
  }

  element.innerHTML = `
    <div class="head">
      <h2>Users & Permissions</h2>
    </div>

    <div class="panel">
      <h3>Employee Management</h3>

      <p>
        Super Admin access is active.
      </p>

      <p>
        Secure employee account creation requires
        a deployed Supabase Edge Function.
        Do not create employee accounts directly
        using the public browser key.
      </p>
    </div>
  `;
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
    if (changed && page !== 'communication') render();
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
    if (c.deleted) farmVersions.delete(key); else farmVersions.set(key,Number(data.version));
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
