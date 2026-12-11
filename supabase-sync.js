"use strict";

(() => {
  const WORKOUTS_KEY = "training-log-workouts-v1";
  const CLOUD_KEYS = [
    "training-log-progression-steps-v1", "training-log-custom-plans-v1",
    "training-log-load-progression-v1", "training-log-progress-tracking-v2",
    "training-log-chain-progress-v1", "training-log-skill-progress-v1",
    "training-log-workout-draft-v1", "training-log-reopen-workout-v1",
  ];
  const DB_NAME = "training-log-private-v1";
  const DB_VERSION = 1;
  let db;
  let user = null;
  let client = null;
  let syncing = false;
  let pending = false;
  let syncTimer = 0;
  let hydrating = false;
  let accountControls = null;
  let hydrated = false;
  const readiness = new Promise((resolve) => { window.__resolveTrainingCloud = resolve; });
  window.TRAINING_CLOUD_READY = readiness;
  const openDb = () => new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("records")) database.createObjectStore("records", { keyPath: "key" });
      if (!database.objectStoreNames.contains("queue")) database.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const requestResult = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const txDone = (tx) => new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  const localGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const localSet = (key, value) => { try { localStorage.setItem(key, value); } catch (error) { console.warn("Local cache unavailable", error); } };
  const privateKey = (uid, key) => `${uid}:${key}`;
  const getRecord = async (key) => requestResult(db.transaction("records").objectStore("records").get(key));
  const putRecord = async (record) => { const tx = db.transaction("records", "readwrite"); tx.objectStore("records").put(record); await txDone(tx); };
  const enqueue = async (operation) => { const tx = db.transaction("queue", "readwrite"); tx.objectStore("queue").add(operation); await txDone(tx); };

  function authPanel() {
    const topbar = document.querySelector(".topbar");
    if (!topbar || document.querySelector("#account-controls")) return;
    const wrap = document.createElement("div");
    wrap.id = "account-controls";
    wrap.className = "account-controls";
    wrap.innerHTML = '<span class="account-status" id="account-status">Saioa hasi gabe</span><button type="button" class="account-button" id="account-open">SAIOA HASI</button><button type="button" class="account-signout" id="account-signout" hidden><span aria-hidden="true">↪</span><span>SAIOA AMAITU</span></button>';
    topbar.append(wrap);
    const dialog = document.createElement("dialog");
    dialog.id = "account-dialog";
    dialog.className = "account-dialog";
    dialog.innerHTML = '<form id="account-form"><button class="account-close" type="button" aria-label="Itxi">×</button><p class="eyebrow">ZURE KONTUA</p><h2 id="account-title">Saioa hasi</h2><p id="account-message" role="status" class="account-message"></p><label class="field"><span class="field-label">EMAILA</span><input name="email" type="email" autocomplete="email" required></label><label class="field"><span class="field-label" id="account-password-label">PASAHITZA</span><input name="password" type="password" minlength="6" autocomplete="current-password" required></label><div class="account-actions"><button class="submit-button" type="submit">SAIOA HASI</button><button class="account-button" id="account-register" type="button">Kontua sortu</button><button class="submit-button" id="account-update-password" type="button" hidden>GORDE PASAHITZ BERRIA</button></div><div class="account-divider"><span>EDO</span></div><button class="google-signin-button" id="account-google" type="button"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12z"/></svg><span>Jarraitu Google-rekin</span><span class="google-button-arrow" aria-hidden="true">↗</span></button><button class="account-link" id="account-reset" type="button">Pasahitza ahaztu duzu?</button><button class="account-link" id="account-mode" type="button">Ez duzu konturik? Erregistratu</button></form>';
    document.body.append(dialog);
    const byId = (id) => document.getElementById(id);
    let mode = "login";
    const say = (text, isError = false) => { byId("account-message").textContent = text; byId("account-message").classList.toggle("is-error", isError); };
    const setMode = (next) => {
      mode = next;
      const signup = mode === "signup";
      const recovery = mode === "recovery";
      byId("account-title").textContent = signup ? "Kontua sortu" : "Saioa hasi";
      if (recovery) byId("account-title").textContent = "Pasahitz berria";
      byId("account-mode").textContent = signup ? "Baduzu kontua? Saioa hasi" : "Ez duzu konturik? Erregistratu";
      byId("account-register").hidden = !signup;
      byId("account-update-password").hidden = !recovery;
      dialog.querySelector('[type="submit"]').hidden = signup || recovery;
      byId("account-google").hidden = recovery;
      byId("account-reset").hidden = recovery;
      byId("account-mode").hidden = recovery;
      byId("account-password-label").textContent = recovery ? "PASAHITZ BERRIA" : "PASAHITZA";
      byId("account-form").elements.password.autocomplete = recovery ? "new-password" : "current-password";
    };
    byId("account-open").onclick = () => { setMode("login"); say(""); dialog.showModal(); };
    byId("account-mode").onclick = () => { setMode(mode === "login" ? "signup" : "login"); say(""); };
    byId("account-register").onclick = async () => {
      try {
        const formData = new FormData(byId("account-form"));
        const { error } = await client.auth.signUp({ email: formData.get("email"), password: formData.get("password"), options: { emailRedirectTo: location.href.split("?")[0] } });
        if (error) throw error;
        say("Egiaztatu zure posta elektronikoa kontua aktibatzeko.");
      } catch (error) { say(error.message, true); }
    };
    byId("account-update-password").onclick = async () => {
      try {
        const password = byId("account-form").elements.password.value;
        if (password.length < 6) return say("Pasahitzak gutxienez 6 karaktere izan behar ditu.", true);
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        say("Pasahitza eguneratu da.");
        window.setTimeout(() => dialog.close(), 700);
      } catch (error) { say(error.message, true); }
    };
    byId("account-form").onsubmit = async (event) => {
      event.preventDefault();
      try {
        const formData = new FormData(event.currentTarget);
        const { error } = await client.auth.signInWithPassword({ email: formData.get("email"), password: formData.get("password") });
        if (error) throw error;
        dialog.close();
      } catch (error) { say(error.message, true); }
    };
    byId("account-google").onclick = async () => {
      const { error } = await client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.href.split("?")[0] } });
      if (error) say(error.message, true);
    };
    byId("account-reset").onclick = async () => {
      const email = new FormData(byId("account-form")).get("email");
      if (!email) return say("Idatzi lehenik zure emaila.", true);
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("?")[0] });
      say(error ? error.message : "Pasahitza berrezartzeko esteka bidali dizugu.", Boolean(error));
    };
    byId("account-signout").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.querySelector("span:last-child").textContent = "SAIOA IXTEN…";
      try {
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) throw error;
        user = null;
        hydrated = false;
        localSet("training-log-active-user-v1", "");
        localSet(WORKOUTS_KEY, "[]");
        for (const key of CLOUD_KEYS) localSet(key, "{}");
        updateAccountUI(accountControls, null);
        window.location.reload();
      } catch (error) {
        button.disabled = false;
        button.querySelector("span:last-child").textContent = "SAIOA AMAITU";
        const status = controlsStatus();
        if (status) status.textContent = `Ezin izan da saioa amaitu: ${error.message}`;
        console.error("Could not sign out.", error);
      }
    };
    dialog.querySelector(".account-close").onclick = () => dialog.close();
    return { status: byId("account-status"), open: byId("account-open"), signout: byId("account-signout") };
  }

  function controlsStatus() { return accountControls?.status || null; }

  function applyPrivateState(state) {
    for (const key of CLOUD_KEYS) {
      const value = state?.[key];
      if (value == null) {
        localStorage.removeItem(key);
        continue;
      }
      if (key === "training-log-progression-steps-v1" && (value.version !== 1 || !value.skills || typeof value.skills !== "object" || Array.isArray(value.skills))) {
        localStorage.removeItem(key);
        continue;
      }
      if (key === "training-log-skill-progress-v1" && (value.version !== 1 || !value.skills || typeof value.skills !== "object" || Array.isArray(value.skills))) {
        localStorage.removeItem(key);
        continue;
      }
      localSet(key, JSON.stringify(value));
    }
  }

  async function hydrateUser(nextUser) {
    user = nextUser;
    if (!user) {
      document.body.classList.add("auth-required");
      localSet(WORKOUTS_KEY, "[]");
      for (const key of CLOUD_KEYS) localSet(key, "{}");
      hydrated = true;
      window.__resolveTrainingCloud();
      return;
    }
    document.body.classList.add("auth-required");
    const cachedWorkout = await getRecord(privateKey(user.id, WORKOUTS_KEY));
    const cachedState = await getRecord(privateKey(user.id, "state"));
    const queued = await requestResult(db.transaction("queue").objectStore("queue").getAll());
    const hasPendingChanges = queued.some((entry) => entry.user_id === user.id);
    hydrating = true;
    try {
      if (hasPendingChanges && cachedWorkout) localSet(WORKOUTS_KEY, JSON.stringify(cachedWorkout.value || []));
      else if (cachedWorkout) localSet(WORKOUTS_KEY, JSON.stringify(cachedWorkout.value || []));
      if (cachedState) applyPrivateState(cachedState.value);

      try {
        const [row, workoutsResult] = await Promise.all([
          client.from("user_training_state").select("state").eq("user_id", user.id).maybeSingle(),
          client.from("workouts").select("client_id,workout_data").eq("user_id", user.id),
        ]);
        if (row.error) throw row.error;
        if (workoutsResult.error) throw workoutsResult.error;
        const cloudWorkouts = (workoutsResult.data || []).map((r) => ({ ...r.workout_data, id: r.workout_data?.id || r.client_id }));
        const hasCloud = row.data || cloudWorkouts.length;
        if (hasPendingChanges && cachedWorkout) {
          // Keep the queued local snapshot; sync will upsert it after connectivity settles.
        } else if (hasCloud) {
          localSet(WORKOUTS_KEY, JSON.stringify(cloudWorkouts));
          applyPrivateState(row.data?.state);
        } else if (!cachedWorkout && !cachedState) {
          // First account on this device: retain existing local data for one-time import.
        }
        await putRecord({ key: privateKey(user.id, WORKOUTS_KEY), value: JSON.parse(localGet(WORKOUTS_KEY) || "[]") });
        await saveLocalState();
        if (controlsStatus()) controlsStatus().textContent = user.email || "Saioa hasita";
      } catch (error) {
        console.error("Cloud records could not be loaded; showing this account's local copy.", error);
        if (controlsStatus()) controlsStatus().textContent = `${user.email || "Saioa hasita"} · sinkronizazio errorea`;
      }
    } finally {
      hydrating = false;
      hydrated = true;
      document.body.classList.remove("auth-required");
      window.__resolveTrainingCloud();
    }
    if (navigator.onLine) synchronize().catch((error) => console.warn("Sync deferred", error));
  }

  async function saveLocalState() {
    if (!db || !user) return;
    const state = {};
    for (const key of CLOUD_KEYS) {
      const value = localGet(key);
      if (value !== null) { try { state[key] = JSON.parse(value); } catch {} }
    }
    await putRecord({ key: privateKey(user.id, "state"), value: state });
    await enqueue({ user_id: user.id, kind: "state", value: state, created_at: Date.now() });
  }

  async function saveLocalWorkouts() {
    if (!db || !user) return;
    let workouts;
    try { workouts = JSON.parse(localGet(WORKOUTS_KEY) || "[]"); } catch { return; }
    await putRecord({ key: privateKey(user.id, WORKOUTS_KEY), value: workouts });
    await enqueue({ user_id: user.id, kind: "workouts", value: workouts, created_at: Date.now() });
  }

  async function synchronize() {
    if (!user || !navigator.onLine || syncing || !hydrated) { pending = true; return; }
    syncing = true;
    pending = false;
    try {
      const workoutRecord = await getRecord(privateKey(user.id, WORKOUTS_KEY));
      if (workoutRecord) {
        const records = (workoutRecord.value || []).map((workout) => ({
          user_id: user.id,
          client_id: String(workout.id),
          workout_data: workout,
          updated_at: new Date().toISOString(),
        }));
        if (records.length) {
          const { error } = await client.from("workouts").upsert(records, { onConflict: "user_id,client_id" });
          if (error) throw error;
        }
        const ids = records.map((r) => r.client_id);
        const { data: existing, error } = await client.from("workouts").select("client_id").eq("user_id", user.id);
        if (error) throw error;
        const stale = (existing || []).filter((r) => !ids.includes(r.client_id)).map((r) => r.client_id);
        if (stale.length) { const result = await client.from("workouts").delete().eq("user_id", user.id).in("client_id", stale); if (result.error) throw result.error; }
      }
      const stateRecord = await getRecord(privateKey(user.id, "state"));
      if (stateRecord) {
        const { error } = await client.from("user_training_state").upsert({ user_id: user.id, state: stateRecord.value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (error) throw error;
      }
      const queued = await requestResult(db.transaction("queue").objectStore("queue").getAll());
      const tx = db.transaction("queue", "readwrite");
      for (const entry of queued) if (entry.user_id === user.id) tx.objectStore("queue").delete(entry.id);
      await txDone(tx);
      window.dispatchEvent(new CustomEvent("training-sync", { detail: { synced: true } }));
    } catch (error) {
      if (navigator.onLine) { pending = true; window.setTimeout(() => scheduleSync(0), 10000); }
      throw error;
    } finally {
      syncing = false;
      if (pending && navigator.onLine) { pending = false; scheduleSync(250); }
    }
  }

  function scheduleSync(delay = 700) {
    if (!user || !navigator.onLine) { pending = true; return; }
    clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => synchronize().catch((error) => console.warn("Sync will retry", error)), delay);
  }

  function updateAccountUI(controls, currentUser) {
    if (!controls) return;
    controls.status.textContent = currentUser ? currentUser.email : (navigator.onLine ? "Konturik gabe · datuak saio-hasieran sinkronizatuko dira" : "Lineaz kanpo");
    controls.open.hidden = Boolean(currentUser);
    controls.signout.hidden = !currentUser;
    document.body.classList.add("auth-required");
  }

  async function start() {
    const controls = authPanel();
    accountControls = controls;
    try {
      db = await openDb();
      if (!window.supabase?.createClient) throw new Error("Supabase SDK unavailable");
      const { url, key } = window.TRAINING_SUPABASE_CONFIG;
      client = window.supabase.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      window.TRAINING_SUPABASE = client;
      const { data: { session } } = await client.auth.getSession();
      updateAccountUI(controls, session?.user || null);
      if (session?.user) {
        localSet("training-log-active-user-v1", session.user.id);
        await hydrateUser(session.user);
      }
      else {
        const lastUser = localGet("training-log-active-user-v1");
        if (lastUser) {
          // Keep the protected UI closed until this same account signs back in.
          localSet(WORKOUTS_KEY, "[]");
          for (const key of CLOUD_KEYS) localSet(key, "{}");
        }
        hydrated = true;
        window.__resolveTrainingCloud();
      }
      client.auth.onAuthStateChange((event, nextSession) => {
        updateAccountUI(controls, nextSession?.user || null);
        localSet("training-log-active-user-v1", nextSession?.user?.id || "");
        if (event === "PASSWORD_RECOVERY") {
          const dialog = document.getElementById("account-dialog");
          document.getElementById("account-title").textContent = "Pasahitz berria";
          document.getElementById("account-password-label").textContent = "PASAHITZ BERRIA";
          document.getElementById("account-form").elements.password.autocomplete = "new-password";
          document.getElementById("account-form").querySelector('[type="submit"]').hidden = true;
          document.getElementById("account-register").hidden = true;
          document.getElementById("account-update-password").hidden = false;
          document.getElementById("account-google").hidden = true;
          document.getElementById("account-reset").hidden = true;
          document.getElementById("account-mode").hidden = true;
          if (!dialog.open) dialog.showModal();
        }
        setTimeout(async () => {
          try {
            await hydrateUser(nextSession?.user || null);
            if (["SIGNED_IN", "SIGNED_OUT"].includes(event)) location.reload();
          } catch (error) { console.error("Account data could not load", error); }
        }, 0);
      });
    } catch (error) {
      console.error("Cloud connection unavailable; using offline browser storage.", error);
      const activeId = localGet("training-log-active-user-v1");
      if (activeId && !navigator.onLine && db) {
        try {
          user = { id: activeId };
          const cachedWorkout = await getRecord(privateKey(activeId, WORKOUTS_KEY));
          const cachedState = await getRecord(privateKey(activeId, "state"));
          if (cachedWorkout) localSet(WORKOUTS_KEY, JSON.stringify(cachedWorkout.value || []));
          for (const key of CLOUD_KEYS) localSet(key, JSON.stringify(cachedState?.value?.[key] ?? {}));
          hydrated = true;
          document.body.classList.remove("auth-required");
          window.__resolveTrainingCloud();
          return;
        } catch (offlineError) { console.error("Offline account data could not be restored.", offlineError); }
      }
      document.body.classList.add("auth-required");
      hydrated = true;
      window.__resolveTrainingCloud();
    }
  }

  const nativeSet = Storage.prototype.setItem;
  const nativeRemove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (key, value) {
    nativeSet.call(this, key, value);
    if (!hydrating && this === localStorage && CLOUD_KEYS.includes(key)) saveLocalState().then(() => scheduleSync()).catch((e) => console.warn("State sync queued", e));
    if (!hydrating && this === localStorage && key === WORKOUTS_KEY) saveLocalWorkouts().then(() => scheduleSync()).catch((e) => console.warn("Workout sync queued", e));
  };
  Storage.prototype.removeItem = function (key) {
    nativeRemove.call(this, key);
    if (!hydrating && this === localStorage && CLOUD_KEYS.includes(key)) saveLocalState().then(() => scheduleSync()).catch((e) => console.warn("State sync queued", e));
  };
  window.addEventListener("online", () => { pending = true; synchronize().catch((error) => console.warn("Sync will retry", error)); });
  window.addEventListener("offline", () => { pending = true; });
  window.addEventListener("storage", (event) => { if (event.key === WORKOUTS_KEY || CLOUD_KEYS.includes(event.key)) event.key === WORKOUTS_KEY ? saveLocalWorkouts() : saveLocalState(); });
  window.TRAINING_SYNC_NOW = synchronize;
  start();
})();
