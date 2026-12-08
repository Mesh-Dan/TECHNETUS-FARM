(function () {
  "use strict";
  const channels = [
    ["general", "General Team", "GT"], ["hatchery", "Hatchery Team", "HT"],
    ["brooding", "Brooding Team", "BT"], ["sales", "Sales Team", "ST"],
    ["announcements", "Admin Announcements", "AA"]
  ];
  const drafts = new Map(), replies = new Map(), retryIds = new Map(), sends = new Set();
  const photos = new Map(), acknowledgments = new Set();
  const jpegPattern = /^\/9j\/[A-Za-z0-9+/]*={0,2}$/;
  const uuidPattern = /^[0-9a-f-]{36}$/i;
  const $ = id => document.getElementById(id);
  let selected = "general", messages = [], owner = null, subscription, timer, request = 0;
  let renderedKey, profileBusy = false;

  const escapeText = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));
  const user = () => typeof sessionUser !== "undefined" && userProfile?.active === true ? sessionUser : null;
  const onPage = () => page === "communication" && Boolean(user());
  const online = () => navigator.onLine;
  const canPost = () => selected !== "announcements" ||
    ["admin","super_admin","superadmin","owner"].includes(String(userProfile?.role || "").toLowerCase().replace(/ /g,"_"));
  const profileName = () => String(userProfile?.full_name || "").trim();
  function displayName(name) {
    const value = String(name || "").trim();
    return !value || /^team member$/i.test(value) ? "Name unavailable" : value;
  }
  function imageSrc(jpeg) {
    return typeof jpeg === "string" && jpeg.length <= 96000 && jpegPattern.test(jpeg) ? 'data:image/jpeg;base64,'+jpeg : "";
  }
  function avatar(name, jpeg, css = "") {
    const src = imageSrc(jpeg);
    const initials = displayName(name).match(/^Name unavailable$/) ? "?" :
      Array.from(displayName(name).split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join("")).join("").toUpperCase();
    return `<span class="tc-avatar ${css}" aria-hidden="true">${src ? `<img alt="" src="${src}">` : escapeText(initials)}</span>`;
  }
  const dateKey = d => d.toLocaleDateString("en-KE",{timeZone:"Africa/Nairobi",year:"numeric",month:"short",day:"numeric"});
  function dayLabel(date) {
    const label = dateKey(date), now = Date.now();
    return label===dateKey(new Date(now)) ? "Today" : label===dateKey(new Date(now-86400000)) ? "Yesterday" : label;
  }

  function display(forceBottom = false) {
    const target = $("teamMessageHistory");
    if (!target || !onPage()) return;
    const key = JSON.stringify(messages.map(m=>[m.id,m.sender_name,m.message,m.reply_to,m.reply_name,m.reply_message,m.delivered_at,
      m.avatar_revision,photos.get(m.sender_id)?.revision]));
    if (renderedKey === key && !forceBottom) return;
    const previousTop = target.scrollTop;
    const keepBottom = forceBottom || renderedKey == null || target.scrollHeight-previousTop-target.clientHeight<85;
    const focus = document.activeElement;
    const focusData = target.contains(focus) ? [focus.getAttribute("data-reply"),focus.getAttribute("data-jump"),focus.closest("[data-chat-message]")?.dataset.chatMessage] : null;
    renderedKey = key;
    const messageIds = new Set(messages.map(m=>m.id));
    let lastDay;
    target.innerHTML = messages.length ? messages.map(m => {
      const mine = m.sender_id === user().id, validID = uuidPattern.test(m.id), name = displayName(m.sender_name);
      const photo = photos.get(m.sender_id), date = new Date(m.created_at);
      const day = Number.isFinite(date.getTime()) ? dateKey(date) : "";
      const separator = day && day !== lastDay ? `<div class="tc-day">${escapeText(dayLabel(date))}</div>` : "";
      lastDay = day;
      const receipt = m.delivered_at ? "Delivered to at least one other staff member’s chat" : "Sent to ERP; delivery not yet confirmed";
      const time = day ? date.toLocaleTimeString("en-KE",{timeZone:"Africa/Nairobi",hour:"numeric",minute:"2-digit"}) : "";
      const canJump = uuidPattern.test(m.reply_to) && messageIds.has(m.reply_to);
      const quote = m.reply_to ? `<${canJump ? 'button type="button" data-jump="'+m.reply_to+'"' : "div"} class="tc-quote">
        <strong>${escapeText(displayName(m.reply_name))}</strong><span>${escapeText(m.reply_message || "")}</span>
        </${canJump ? "button" : "div"}>` : "";
      return `${separator}<div class="tc-row${mine ? " tc-row--own" : ""}" data-chat-message="${validID ? m.id : ""}" tabindex="-1">
        ${avatar(name,photo && photo.revision===m.avatar_revision ? photo.jpeg : "")}
        <article class="tc-bubble">
          <div class="tc-sender">${escapeText(name)}${mine ? ' <span>(you)</span>' : ""}</div>
          ${quote}<p class="tc-text">${escapeText(m.message)}</p>
          <div class="tc-message-foot">${canPost() && validID ? `<button type="button" class="tc-reply" data-reply="${m.id}" aria-label="Reply to ${escapeText(name)}">Reply</button>` : ""}
            <time class="tc-time"${day ? ' datetime="'+date.toISOString()+'"' : ""}>${escapeText(time)}</time>
            ${mine ? `<span class="tc-check${m.delivered_at ? " tc-delivered" : ""}" role="img" title="${receipt}" aria-label="${receipt}">${m.delivered_at ? "✓✓" : "✓"}</span>` : ""}</div>
        </article></div>`;
    }).join("") : '<p class="tc-empty">No messages in this chat yet.</p>';
    if (focusData && uuidPattern.test(focusData[2])) {
      const row = target.querySelector(`[data-chat-message="${focusData[2]}"]`);
      const restored = focusData[0] ? row?.querySelector("[data-reply]") : focusData[1] ? row?.querySelector("[data-jump]") : row;
      (restored || target).focus({preventScroll:true});
    }
    target.scrollTop = keepBottom ? target.scrollHeight : previousTop;
  }

  async function load(forceBottom = false) {
    if (!onPage() || !supabaseClient || document.hidden || !online()) return;
    const channel = selected, account = user().id, version = ++request;
    const current = () => version===request && onPage() && user().id===account && selected===channel;
    try {
      const {data,error} = await supabaseClient.rpc("team_chat_history",{p_channel:channel});
      if (!current()) return;
      if (error) throw error;
      messages = Array.isArray(data) ? data : [];
      $("teamMessageStatus").textContent = "Shared team chat";
      display(forceBottom);
      if (document.hidden) return;
      const missing = [...new Set(messages.filter(m=>m.avatar_revision && photos.get(m.sender_id)?.revision!==m.avatar_revision).map(m=>m.sender_id))];
      const incoming = messages.filter(m=>m.sender_id!==account && !acknowledgments.has(m.id)).map(m=>m.id);
      if (photos.size>300) photos.clear();
      if (acknowledgments.size>5000) acknowledgments.clear();
      if (missing.length) void supabaseClient.rpc("team_chat_photos",{p_ids:missing}).then(result=>{
        if (!result.error && current()) {
          for (const p of result.data || []) photos.set(p.profile_id,{revision:p.revision,jpeg:p.jpeg});
          display();
        }
      }).catch(()=>{});
      if (incoming.length) void supabaseClient.rpc("team_chat_receive",{p_channel:channel,p_ids:incoming}).then(result=>{
        if (!result.error && current()) incoming.forEach(id=>acknowledgments.add(id));
      }).catch(()=>{});
    } catch {
      if (current() && $("teamMessageStatus")) $("teamMessageStatus").textContent="Chat couldn’t refresh. Retrying when connected.";
    }
  }

  function syncReply() {
    const bar = $("tcReplyDraft"), selectedReply = replies.get(selected);
    if (!bar) return;
    bar.hidden = !selectedReply;
    if (selectedReply) bar.querySelector("span").textContent = "Replying to "+displayName(selectedReply.sender_name)+": "+selectedReply.message.slice(0,130);
  }
  function refreshComposer() {
    const box = $("tcComposer");
    if (!box) return;
    const hasName = Boolean(profileName());
    box.elements.message.disabled = !hasName;
    box.elements.message.placeholder = hasName ? "Type a message" : "Add your name in My profile to send";
    box.querySelector('button[type="submit"]').disabled = !hasName || sends.has(user().id+":"+selected);
  }

  async function send(event) {
    event.preventDefault();
    if (!onPage() || !canPost() || !profileName()) return;
    const form = event.target, box = form.elements.message, draft = box.value, text = draft.trim();
    const ch = selected, account = user().id, key = account+":"+ch;
    const reply = replies.get(ch)?.id || null;
    const stillHere = () => onPage() && user().id===account && selected===ch;
    if (!text || text.length>3000 || sends.has(key)) return;
    if (!online()) { $("tcFeedback").textContent="You’re offline. Your draft is still here."; return; }
    const lastTry = retryIds.get(ch);
    const id = lastTry?.text===text && lastTry.reply===reply ? lastTry.id : crypto.randomUUID();
    retryIds.set(ch,{id,text,reply});
    sends.add(key);
    refreshComposer();
    $("tcFeedback").textContent = "";
    try {
      const {error} = await supabaseClient.rpc("team_chat_send",{p_id:id,p_channel:ch,p_message:text,p_reply_to:reply});
      if (error) throw error;
      if (user()?.id!==account) return;
      retryIds.delete(ch);
      if (drafts.get(ch)===draft) drafts.delete(ch);
      if (replies.get(ch)?.id===reply) replies.delete(ch);
      if (stillHere()) {
        const activeBox = $("tcComposer").elements.message;
        if (activeBox.value===draft) activeBox.value="";
        syncReply();
        await load(true);
      }
    } catch {
      if (stillHere()) $("tcFeedback").textContent="Send not confirmed. Retry with the same text to avoid a duplicate.";
    } finally {
      sends.delete(key);
      if (stillHere()) refreshComposer();
    }
  }

  async function cropPhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size>10*1024*1024) throw Error("Choose a JPG, PNG or WebP image under 10 MB.");
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=url;});
      const width = img.naturalWidth, height = img.naturalHeight;
      if (!width || !height || width*height>45000000) throw Error("Choose a smaller photo.");
      const canvas = document.createElement("canvas");
      canvas.width=canvas.height=160;
      const ctx = canvas.getContext("2d"), square = Math.min(width,height);
      ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,160,160);
      ctx.drawImage(img,(width-square)/2,(height-square)/2,square,square,0,0,160,160);
      const jpeg = canvas.toDataURL("image/jpeg",0.86).split(",")[1];
      if (!imageSrc(jpeg)) throw Error("That photo couldn’t be resized.");
      return jpeg;
    } finally { URL.revokeObjectURL(url); }
  }

  function openProfile() {
    const panel = $("tcProfile"), form = $("tcProfileForm");
    const account = user().id;
    if (panel.open) return;
    form.reset();
    form.elements.name.disabled=Boolean(profileName());
    form.elements.name.required=!profileName();
    form.elements.name.value=profileName();
    $("tcPhotoRemove").checked=false;
    $("tcProfileFeedback").textContent="";
    $("tcProfileAvatar").innerHTML=avatar(profileName(),photos.get(account)?.jpeg,"tc-avatar--profile");
    panel.showModal();
    void supabaseClient.rpc("team_chat_photos",{p_ids:[account]}).then(r=>{
      if (!r.error && onPage() && user().id===account && panel.open && !$("tcPhotoFile").files.length) {
        $("tcProfileAvatar").innerHTML=avatar(profileName(),r.data?.[0]?.jpeg,"tc-avatar--profile");
      }
    }).catch(()=>{});
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!onPage() || profileBusy) return;
    const form = event.target, account = user().id, current = () => onPage() && user().id===account && $("tcProfileForm")===form;
    const file = $("tcPhotoFile").files[0], remove = $("tcPhotoRemove").checked;
    const name = profileName() ? null : form.elements.name.value.trim();
    const status = $("tcProfileFeedback");
    if (!online()) { status.textContent="Connect to the internet to save your profile.";return; }
    if (name!==null && name.length<2) { status.textContent="Enter your full name.";return; }
    if (remove && file) { status.textContent="Choose either a new photo or Remove current photo.";return; }
    if (!file && !remove && name===null) { $("tcProfile").close();return; }
    profileBusy=true;
    const button = form.querySelector('button[type="submit"]');
    button.disabled=true;
    status.textContent="Saving…";
    try {
      let jpeg = null;
      if (file) {
        try { jpeg = await cropPhoto(file); }
        catch (e) { if (current()) status.textContent=e instanceof Error ? e.message : "That image couldn’t be opened."; return; }
      }
      if (!current()) return;
      const {data,error} = await supabaseClient.rpc("team_chat_profile",{p_name:name,p_change_photo:Boolean(file||remove),p_jpeg:jpeg});
      if (error) throw error;
      if (user()?.id!==account) return;
      if (data) userProfile.full_name=data;
      photos.delete(account);
      if (current()) {
        $("tcProfile").close();
        $("tcOpenProfile").textContent="My profile";
        refreshComposer();
        await load();
      }
    } catch {
      if (current()) status.textContent="Profile wasn’t saved. Please try again.";
    } finally { profileBusy=false;button.disabled=false; }
  }

  function stop(reset = false) {
    request++;
    if (timer) clearInterval(timer);
    timer=null;
    if (subscription && supabaseClient) void supabaseClient.removeChannel(subscription);
    subscription=null;
    messages=[]; renderedKey=null; photos.clear(); acknowledgments.clear();
    if (reset) { owner=null; selected="general"; drafts.clear(); replies.clear(); retryIds.clear(); }
  }
  window.technestusResetChat = () => stop(true);
  function start() {
    if (subscription || timer || !supabaseClient) return;
    subscription=supabaseClient.channel("technestus-team-communication")
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"team_messages"},({new: row})=>{
        if (row?.channel===selected) void load();
      }).subscribe();
    timer=setInterval(()=>{
      if (!user() || user().id!==owner) stop(true);
      else if (onPage()) void load();
    },8000);
  }
  function show() {
    const main=$("main");
    if (!main || !onPage()) return;
    const [,title,badge]=channels.find(c=>c[0]===selected);
    if ($("tcProfile")?.open) $("tcProfile").close();
    renderedKey=null;
    main.innerHTML=`<div class="head"><div><h2>💬 Communication</h2></div></div>
      <section class="tc-shell" aria-label="Technestus team chat">
        <div class="tc-channels" role="group" aria-label="Team chats"><h3>Team chats</h3>
          ${channels.map(([id,name,icon])=>`<button type="button" class="tc-channel" data-chat-channel="${id}" aria-current="${selected===id}">
            <span class="tc-avatar" aria-hidden="true">${icon}</span><span>${name}</span></button>`).join("")}
        </div>
        <div class="tc-thread">
          <div class="tc-head"><span class="tc-avatar" aria-hidden="true">${badge}</span>
            <div><strong>${title}</strong><div class="tc-status" id="teamMessageStatus" role="status">${online() ? "Loading messages…" : "You’re offline"}</div></div>
            <button type="button" id="tcOpenProfile">${profileName() ? "My profile" : "Set up profile"}</button>
          </div>
          <div id="teamMessageHistory" class="tc-history" role="region" aria-label="Message history" tabindex="0">
            <p class="tc-empty">${online() ? "Loading messages…" : "Connect to the internet to load messages."}</p>
          </div>
          <div class="tc-compose">
            ${canPost() ? `<form id="tcComposer">
              <div id="tcReplyDraft" class="tc-reply-draft" hidden><span></span><button type="button" aria-label="Cancel reply">×</button></div>
              <div class="tc-inputrow"><textarea aria-label="Message" name="message" rows="1" maxlength="3000" required></textarea>
                <button class="tc-send" type="submit">Send</button></div>
              <p class="tc-feedback" id="tcFeedback" role="status"></p>
            </form>` : '<p class="tc-locked">Only administrators can post in this chat.</p>'}
          </div>
        </div>
        <dialog class="tc-profile" id="tcProfile" aria-labelledby="tcProfileHeading">
          <form id="tcProfileForm">
            <h3 id="tcProfileHeading">My chat profile</h3><div id="tcProfileAvatar"></div>
            <label for="tcProfileName">Full name</label>
            <input type="text" id="tcProfileName" name="name" maxlength="120" autocomplete="name">
            <p>Your chat uses your ERP account name. Sign in with your usual email and password.</p>
            <label for="tcPhotoFile">Profile photo</label>
            <input id="tcPhotoFile" type="file" accept="image/jpeg,image/png,image/webp">
            <label class="tc-remove"><input id="tcPhotoRemove" type="checkbox"> Remove current photo</label>
            <p>Only staff with ERP access can see your photo.</p>
            <p class="tc-feedback" id="tcProfileFeedback" role="status"></p>
            <div class="tc-profile-actions"><button type="button" id="tcCloseProfile">Cancel</button><button class="tc-send" type="submit">Save profile</button></div>
          </form>
        </dialog>
      </section>`;
    $("tcOpenProfile").addEventListener("click",openProfile);
    $("tcCloseProfile").addEventListener("click",()=>$("tcProfile").close());
    $("tcProfileForm").addEventListener("submit",saveProfile);
    for (const b of main.querySelectorAll("[data-chat-channel]")) b.addEventListener("click",()=>{
      if (selected===b.dataset.chatChannel) return;
      selected=b.dataset.chatChannel; messages=[]; show();
      main.querySelector('[aria-current="true"]')?.focus();
    });
    $("teamMessageHistory").addEventListener("click", event=>{
      const reply=event.target.closest("[data-reply]")?.dataset.reply;
      const jump=event.target.closest("[data-jump]")?.dataset.jump;
      if (reply && canPost()) {
        const message=messages.find(m=>m.id===reply);
        if (message) { replies.set(selected,message); syncReply(); $("tcComposer").elements.message.focus(); }
      }
      if (uuidPattern.test(jump)) {
        const row=$("teamMessageHistory").querySelector(`[data-chat-message="${jump}"]`);
        row?.focus({preventScroll:true}); row?.scrollIntoView?.({block:"nearest"});
      }
    });
    const form=$("tcComposer");
    if (form) {
      const ch=selected;
      form.elements.message.value=drafts.get(ch)||"";
      form.elements.message.addEventListener("input",()=>drafts.set(ch,form.elements.message.value));
      form.addEventListener("submit",send);
      $("tcReplyDraft").querySelector("button").addEventListener("click",()=>{
        replies.delete(ch); syncReply(); form.elements.message.focus();
      });
      refreshComposer(); syncReply();
    }
    if (messages.length) display();
    void load();
  }
  document.addEventListener("visibilitychange",()=>{ if (!document.hidden && onPage()) void load(); });
  window.addEventListener("online",()=>{ if (onPage()) void load(); });
  const originalNav = nav, originalRender = render;
  nav = function () {
    originalNav();
    if (!user() || !$("nav") || $("communicationNav")) return;
    const b = document.createElement("button");
    b.id="communicationNav"; b.type="button"; b.textContent="💬 Communication";
    if (page==="communication") b.classList.add("active");
    b.addEventListener("click",()=>{ page="communication";render(); });
    $("nav").appendChild(b);
  };
  render = function () {
    if (user()?.id!==owner) stop(true);
    if (onPage()) {
      owner=user().id; start(); nav(); show(); return;
    }
    if (timer || subscription) stop();
    return originalRender.apply(this,arguments);
  };
})();
