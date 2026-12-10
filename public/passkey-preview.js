window.TECHNESTUS_PASSKEY_SAMPLE = true;
const demoUser = {id:'technestus-example-user'};
let loginPending = false, sessionUser = null, userProfile = null, signInMethod = null, keys = [];
const resetSignInFields = () => {};
const showAuthError = value => {document.getElementById('authError').textContent = value;};
const openModal = (title,html) => {
  document.getElementById('mtitle').textContent = title;
  document.getElementById('mbody').innerHTML = html;
  document.getElementById('modal').classList.add('show');
};
const activateUser = async (user,method) => {
  sessionUser = user;userProfile = {active:true};signInMethod = method;
  document.getElementById('authGate').hidden = true;
  document.getElementById('demoAccount').hidden = false;
};
const supabaseClient = {auth:{
  async signInWithPasskey() {
    if (!keys.length) return {error:{name:'NotAllowedError'}};
    return {data:{user:demoUser,session:{demonstration:true}}};
  },
  async registerPasskey() {
    const key = {id:'sample-'+(keys.length+1),friendly_name:'Sample phone passkey'};
    keys.push(key);return {data:key};
  },
  passkey:{
    async list(){return {data:[...keys]};},
    async delete({passkeyId}){keys = keys.filter(x=>x.id!==passkeyId);return {error:null};}
  },
  async signOut(){return {error:null};}
}};
