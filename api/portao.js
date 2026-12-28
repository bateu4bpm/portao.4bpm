const MASTER_CPF = "05455478907";
const ESP_WINDOW_MS = 18000;
const APP_WINDOW_MS = 20000;

const SUPABASE_URL = String(
  process.env.SUPABASE_URL || "https://ktoooojwqhhpodamzpla.supabase.co"
).replace(/\/+$/, "");

const SUPABASE_KEY = String(
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "sb_publishable_Q9wt-EKyr9QsfzGlDJlVtA_UVIxOVMj"
).trim();

const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const fallbackStore = globalThis.__PORTAO_4BPM_STORE__ || {
  espLastSeen: 0,
  espSsid: "",
  espSerial: "",
  lastSerialLogKey: "",
  appLastSeen: 0,
  appUser: "",
  pendingOpen: false,
  lastSeq: 0,
  noticeImage: "",
  history: [],
  schedules: [
    { hora: "06:30", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "12:00", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "18:00", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "22:00", ativo: false, dias: [false, false, false, false, false, false, false] }
  ],
  users: [
    {
      id: "227",
      postoGrad: "Soldado",
      nome: "Sd. Kleber",
      nomeGuerra: "Sd. Kleber",
      nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
      cpf: MASTER_CPF,
      celular: "44920000905",
      celular2: "",
      senha: "05455",
      status: "ATIVO",
      isAdmin: true,
      isMaster: true,
      role: "ADM_MASTER",
      bioId: ""
    }
  ]
};
globalThis.__PORTAO_4BPM_STORE__ = fallbackStore;

let lastStorageError = "";

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function normalizePhone(val) {
  let d = onlyDigits(val);
  if (d.length === 12 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 8 && ["7", "8", "9"].includes(d[0])) d = "449" + d;
  else if (d.length === 9 && d[0] === "9") d = "44" + d;
  else if (d.length === 10) {
    const ddd = d.slice(0, 2);
    const loc = d.slice(2);
    if (["7", "8", "9"].includes(loc[0])) d = ddd + "9" + loc;
  }
  return d;
}

function normalizeName(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function formatNowParts() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit"
  }).formatToParts(now);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

function formatNowLog(nome) {
  const map = formatNowParts();
  return `${nome} - ${map.hour}:${map.minute} (${map.day}/${map.month})`;
}

function mapDbUser(row) {
  const cpf = onlyDigits(row.cpf);
  const isMaster = cpf === MASTER_CPF || Boolean(row.is_master);
  const isAdmin = isMaster || Boolean(row.is_admin);
  return {
    id: String(row.id || ""),
    postoGrad: row.posto_grad || "",
    nome: row.nome || "",
    nomeGuerra: row.nome_guerra || row.nome || "",
    nomeCompleto: row.nome_completo || row.nome || "",
    cpf,
    celular: row.celular || "",
    celular2: row.celular2 || "",
    senha: row.senha || "",
    status: isMaster ? "ATIVO" : row.status || "PENDENTE",
    isAdmin,
    isMaster,
    role: isMaster ? "ADM_MASTER" : isAdmin ? "ADM" : "USER",
    bioId: row.bio_id || ""
  };
}

function toDbUser(u, idx = 0) {
  const cpf = onlyDigits(u.cpf);
  const isMaster = cpf === MASTER_CPF;
  const isAdmin = isMaster ? true : Boolean(u.isAdmin);
  return {
    id: String(u.id || idx + 1),
    posto_grad: u.postoGrad || "",
    nome: u.nome || u.nomeGuerra || u.nomeCompleto || "",
    nome_guerra: u.nomeGuerra || u.nome || "",
    nome_completo: u.nomeCompleto || u.nome || "",
    cpf,
    celular: onlyDigits(u.celular),
    celular2: onlyDigits(u.celular2),
    senha: String(u.senha || "").trim() || cpf.slice(0, 5),
    status: isMaster ? "ATIVO" : u.status || "PENDENTE",
    is_admin: isAdmin,
    is_master: isMaster,
    role: isMaster ? "ADM_MASTER" : isAdmin ? "ADM" : "USER",
    bio_id: u.bioId || "",
    updated_at: new Date().toISOString()
  };
}

async function sbFetch(path, { method = "GET", body = null, prefer = "" } = {}) {
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
    cache: "no-store"
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${res.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

function mergeHistory(dbList) {
  const set = new Set();
  const out = [];
  for (const item of [...(dbList || []), ...fallbackStore.history]) {
    if (item && !set.has(item)) {
      set.add(item);
      out.push(item);
    }
    if (out.length >= 10) break;
  }
  return out;
}

async function getState() {
  if (!USE_SUPABASE) return fallbackStore;

  let st = {};
  let dbHist = [];
  try {
    const rows = await sbFetch("portao_estado?id=eq.1&select=*");
    st = Array.isArray(rows) && rows[0] ? rows[0] : {};
  } catch (err) {
    lastStorageError = err.message || String(err);
  }

  try {
    const histRows = await sbFetch("portao_historico?select=entry&order=id.desc&limit=10");
    dbHist = Array.isArray(histRows) ? histRows.map((r) => r.entry) : [];
  } catch (err) {
    lastStorageError = err.message || String(err);
  }

  const dbLastSeen = Number(st.esp_last_seen || 0);
  const useDbState = dbLastSeen >= fallbackStore.espLastSeen;

  return {
    espLastSeen: useDbState ? dbLastSeen : fallbackStore.espLastSeen,
    espSsid: useDbState ? String(st.esp_ssid || fallbackStore.espSsid) : fallbackStore.espSsid,
    espSerial: useDbState ? String(st.esp_serial || fallbackStore.espSerial) : fallbackStore.espSerial,
    lastSerialLogKey: String(st.last_serial_log_key || fallbackStore.lastSerialLogKey || ""),
    appLastSeen: Math.max(Number(st.app_last_seen || 0), fallbackStore.appLastSeen || 0),
    appUser: String(st.app_user || fallbackStore.appUser || ""),
    pendingOpen: Boolean(st.pending_open) || Boolean(fallbackStore.pendingOpen),
    lastSeq: Math.max(Number(st.seq || 0), fallbackStore.lastSeq || 0),
    noticeImage: String(st.notice_image || fallbackStore.noticeImage || ""),
    history: mergeHistory(dbHist)
  };
}

async function patchState(fields) {
  if ("comando" in fields) fallbackStore.comando = fields.comando;
  if ("pendingOpen" in fields) fallbackStore.pendingOpen = fields.pendingOpen;
  if ("lastSeq" in fields) fallbackStore.lastSeq = fields.lastSeq;
  if ("espOnline" in fields) fallbackStore.espOnline = fields.espOnline;
  if ("espSsid" in fields) fallbackStore.espSsid = fields.espSsid;
  if ("espSerial" in fields) fallbackStore.espSerial = fields.espSerial;
  if ("espLastSeen" in fields) fallbackStore.espLastSeen = fields.espLastSeen;
  if ("lastSerialLogKey" in fields) fallbackStore.lastSerialLogKey = fields.lastSerialLogKey;
  if ("appOnline" in fields) fallbackStore.appOnline = fields.appOnline;
  if ("appUser" in fields) fallbackStore.appUser = fields.appUser;
  if ("appLastSeen" in fields) fallbackStore.appLastSeen = fields.appLastSeen;
  if ("noticeImage" in fields) fallbackStore.noticeImage = fields.noticeImage;

  if (!USE_SUPABASE) return;

  const dbFields = { updated_at: new Date().toISOString() };
  if ("comando" in fields) dbFields.comando = fields.comando;
  if ("pendingOpen" in fields) dbFields.pending_open = fields.pendingOpen;
  if ("lastSeq" in fields) dbFields.seq = fields.lastSeq;
  if ("espOnline" in fields) dbFields.esp_online = fields.espOnline;
  if ("espSsid" in fields) dbFields.esp_ssid = fields.espSsid;
  if ("espSerial" in fields) dbFields.esp_serial = fields.espSerial;
  if ("espLastSeen" in fields) dbFields.esp_last_seen = fields.espLastSeen;
  if ("lastSerialLogKey" in fields) dbFields.last_serial_log_key = fields.lastSerialLogKey;
  if ("appOnline" in fields) dbFields.app_online = fields.appOnline;
  if ("appUser" in fields) dbFields.app_user = fields.appUser;
  if ("appLastSeen" in fields) dbFields.app_last_seen = fields.appLastSeen;
  if ("noticeImage" in fields) dbFields.notice_image = fields.noticeImage;

  try {
    await sbFetch("portao_estado?id=eq.1", { method: "PATCH", body: dbFields });
  } catch (err) {
    lastStorageError = err.message || String(err);
  }
}

async function pushHistory(entry) {
  fallbackStore.history.unshift(entry);
  fallbackStore.history = fallbackStore.history.slice(0, 10);

  if (!USE_SUPABASE) return;
  try {
    await sbFetch("portao_historico", { method: "POST", body: { entry } });
  } catch (err) {
    lastStorageError = err.message || String(err);
  }
}

async function getUsers() {
  if (!USE_SUPABASE) return fallbackStore.users;
  try {
    const rows = await sbFetch("portao_usuarios?select=*&limit=2000");
    return Array.isArray(rows) ? rows.map(mapDbUser) : fallbackStore.users;
  } catch (err) {
    lastStorageError = err.message || String(err);
    return fallbackStore.users;
  }
}

async function getSchedules() {
  if (!USE_SUPABASE) return fallbackStore.schedules;
  try {
    const rows = await sbFetch("portao_schedules?select=*&order=id.asc");
    if (!Array.isArray(rows) || rows.length === 0) return fallbackStore.schedules;
    return rows.map((r) => ({
      hora: r.hora || "06:30",
      ativo: Boolean(r.ativo),
      dias: Array.isArray(r.dias) ? r.dias : [false, false, false, false, false, false, false]
    }));
  } catch (err) {
    lastStorageError = err.message || String(err);
    return fallbackStore.schedules;
  }
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(200).end();

  const urlObj = new URL(req.url, "http://localhost");
  const action = String(req.query?.action || urlObj.searchParams.get("action") || "");
  let payload = {};

  if (req.query?.payload) {
    try {
      payload = JSON.parse(req.query.payload);
    } catch (_) {}
  }
  if (req.method === "POST" && req.body) {
    try {
      const bodyObj = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      payload = { ...payload, ...bodyObj };
    } catch (_) {}
  }

  const now = Date.now();
  lastStorageError = "";

  try {
    if (action === "login") {
      const rawUser = onlyDigits(payload.usuario || payload.cpf || payload.celular);
      const phoneNorm = normalizePhone(rawUser);
      const senha = String(payload.senha || "").trim();
      const users = await getUsers();

      const found = users.find((u) => {
        const uCpf = onlyDigits(u.cpf);
        const uCel = normalizePhone(u.celular);
        return (rawUser && uCpf === rawUser) || (phoneNorm && uCel === phoneNorm);
      });

      const expected = found
        ? String(found.senha || "").trim() || onlyDigits(found.cpf).slice(0, 5)
        : rawUser === MASTER_CPF
        ? "05455"
        : "";

      if (!rawUser || !senha || senha !== expected) {
        return res.status(200).json({ ok: false, message: "Usuário ou senha incorretos." });
      }

      const user =
        found ||
        users.find((u) => onlyDigits(u.cpf) === MASTER_CPF) || {
          id: "227",
          postoGrad: "Soldado",
          nome: "Sd. Kleber",
          nomeGuerra: "Sd. Kleber",
          nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
          cpf: MASTER_CPF,
          celular: "44920000905",
          senha: "05455",
          status: "ATIVO",
          isAdmin: true,
          isMaster: true,
          role: "ADM_MASTER",
          bioId: ""
        };

      if (String(user.status || "").toUpperCase() !== "ATIVO") {
        return res.status(200).json({ ok: false, message: `Usuário com status: ${user.status}` });
      }

      await patchState({ appOnline: true, appLastSeen: now, appUser: user.nome });
      const st = await getState();
      return res.status(200).json({
        ok: true,
        user,
        history: st.history.slice(0, 10),
        storage: USE_SUPABASE ? "supabase" : "memory",
        storageWarning: lastStorageError || undefined
      });
    }

    if (action === "loginBio") {
      const bioId = String(payload.bioId || "").trim();
      const users = await getUsers();
      const found = users.find((u) => u.bioId && u.bioId === bioId);
      if (!found) return res.status(200).json({ ok: false, message: "Digital não encontrada." });
      if (String(found.status || "").toUpperCase() !== "ATIVO") {
        return res.status(200).json({ ok: false, message: `Usuário com status: ${found.status}` });
      }
      await patchState({ appOnline: true, appLastSeen: now, appUser: found.nome });
      const st = await getState();
      return res.status(200).json({ ok: true, user: found, history: st.history.slice(0, 10) });
    }

    if (action === "register") {
      const cleanCpf = onlyDigits(payload.cpf);
      const cleanCel1 = normalizePhone(payload.celular);
      const cleanNome = normalizeName(payload.nomeCompleto || payload.nome);
      if (!cleanCpf || cleanCpf.length !== 11) {
        return res.status(200).json({ ok: false, message: "Informe um CPF válido com 11 números." });
      }
      const senha = String(payload.senha || "").trim() || cleanCpf.slice(0, 5);
      const displayNome = String(payload.nomeGuerra || payload.nomeCompleto || payload.nome || "").trim();
      const users = await getUsers();

      const existing = users.find(
        (u) =>
          onlyDigits(u.cpf) === cleanCpf ||
          (cleanCel1 && normalizePhone(u.celular) === cleanCel1) ||
          (cleanNome && normalizeName(u.nomeCompleto) === cleanNome)
      );

      if (existing) {
        if (String(existing.status || "").toUpperCase() === "BLOQUEADO") {
          return res.status(200).json({ ok: false, message: "Este cadastro está BLOQUEADO." });
        }
        const isMaster = cleanCpf === MASTER_CPF;
        const updated = {
          ...existing,
          postoGrad: payload.postoGrad || existing.postoGrad || "Soldado",
          nomeCompleto: payload.nomeCompleto || existing.nomeCompleto,
          nomeGuerra: payload.nomeGuerra || existing.nomeGuerra || displayNome,
          nome: displayNome,
          cpf: cleanCpf,
          celular: onlyDigits(payload.celular) || existing.celular,
          celular2: onlyDigits(payload.celular2) || existing.celular2 || "",
          senha,
          bioId: payload.bioId || existing.bioId || "",
          status: "ATIVO",
          isAdmin: isMaster ? true : Boolean(existing.isAdmin),
          isMaster,
          role: isMaster ? "ADM_MASTER" : existing.isAdmin ? "ADM" : "USER"
        };
        if (USE_SUPABASE) {
          await sbFetch("portao_usuarios?on_conflict=cpf", {
            method: "POST",
            prefer: "resolution=merge-duplicates",
            body: toDbUser(updated)
          });
        } else {
          const i = fallbackStore.users.findIndex((x) => onlyDigits(x.cpf) === onlyDigits(existing.cpf));
          if (i >= 0) fallbackStore.users[i] = updated;
        }
        await patchState({ appOnline: true, appLastSeen: now, appUser: updated.nome });
        const st = await getState();
        return res.status(200).json({ ok: true, autoApproved: true, user: updated, history: st.history.slice(0, 10) });
      }

      const newUser = {
        id: String(Date.now()),
        postoGrad: payload.postoGrad || "",
        nomeGuerra: payload.nomeGuerra || "",
        nome: displayNome,
        nomeCompleto: payload.nomeCompleto || displayNome,
        cpf: cleanCpf,
        celular: onlyDigits(payload.celular),
        celular2: onlyDigits(payload.celular2),
        senha,
        status: "PENDENTE",
        isAdmin: false,
        isMaster: false,
        role: "USER",
        bioId: payload.bioId || ""
      };
      if (USE_SUPABASE) {
        await sbFetch("portao_usuarios?on_conflict=cpf", {
          method: "POST",
          prefer: "resolution=merge-duplicates",
          body: toDbUser(newUser)
        });
      } else {
        fallbackStore.users.push(newUser);
      }
      return res.status(200).json({ ok: true, autoApproved: false });
    }

    if (action === "getAdminData") {
      const [users, schedules] = await Promise.all([getUsers(), getSchedules()]);
      return res.status(200).json({ ok: true, users, schedules, storage: USE_SUPABASE ? "supabase" : "memory" });
    }

    if (action === "saveAdminData") {
      const callerIsMaster = onlyDigits(payload.adminCpf) === MASTER_CPF;
      if (Array.isArray(payload.users)) {
        const mapped = payload.users.map((u, idx) => toDbUser(u, idx));
        if (USE_SUPABASE) {
          for (let i = 0; i < mapped.length; i += 200) {
            await sbFetch("portao_usuarios?on_conflict=cpf", {
              method: "POST",
              prefer: "resolution=merge-duplicates",
              body: mapped.slice(i, i + 200)
            });
          }
        } else {
          fallbackStore.users = mapped.map(mapDbUser);
        }
      }
      if (callerIsMaster && Array.isArray(payload.schedules)) {
        const schedRows = payload.schedules.slice(0, 4).map((sc, i) => ({
          id: i,
          hora: sc.hora || "06:30",
          ativo: Boolean(sc.ativo),
          dias: Array.isArray(sc.dias) ? sc.dias : [false, false, false, false, false, false, false]
        }));
        if (USE_SUPABASE) {
          await sbFetch("portao_schedules?on_conflict=id", {
            method: "POST",
            prefer: "resolution=merge-duplicates",
            body: schedRows
          });
        } else {
          fallbackStore.schedules = schedRows;
        }
      }
      return res.status(200).json({ ok: true });
    }

    if (action === "appHeartbeat") {
      const nome = String(payload.nome || "App").trim();
      await patchState({ appOnline: true, appLastSeen: now, appUser: nome });
      return res.status(200).json({ ok: true, appOnline: true, user: nome });
    }

    if (action === "openGate") {
      const st = await getState();
      const espOnline = st.espLastSeen > 0 && now - st.espLastSeen <= ESP_WINDOW_MS;
      const nome = String(payload.nome || st.appUser || "Usuário").trim();
      const seq = Number(payload.cmdId || now);
      const logEntry = formatNowLog(nome);
      await patchState({ comando: "ABRIR", pendingOpen: true, lastSeq: seq });
      await pushHistory(logEntry);
      const nextSt = await getState();
      return res.status(200).json({
        ok: true,
        cmdId: seq,
        espOnline,
        ssid: st.espSsid,
        readyToOpen: espOnline,
        history: nextSt.history.slice(0, 10),
        storageWarning: lastStorageError || undefined
      });
    }

    if (action === "espStatus" || action === "pingEsp") {
      const st = await getState();
      const online = st.espLastSeen > 0 && now - st.espLastSeen <= ESP_WINDOW_MS;
      const appOnline = st.appLastSeen > 0 && now - st.appLastSeen <= APP_WINDOW_MS;
      return res.status(200).json({
        ok: true,
        online,
        appOnline,
        ssid: st.espSsid,
        wifi: st.espSsid,
        serial: st.espSerial,
        lastSeen: st.espLastSeen,
        readyToOpen: online && !st.pendingOpen,
        storage: USE_SUPABASE ? "supabase" : "memory",
        storageWarning: lastStorageError || undefined,
        history: st.history.slice(0, 10)
      });
    }

    if (action === "pollEsp" || action === "pollGate") {
      const st = await getState();
      const ssid = String(
        req.query?.ssid || urlObj.searchParams.get("ssid") || payload.ssid || st.espSsid || ""
      ).trim();
      const serial = String(
        req.query?.serial || urlObj.searchParams.get("serial") || payload.serial || st.espSerial || "WEMOS-COM5"
      ).trim();
      const nextSsid = ssid || st.espSsid;

      const wasOffline = st.espLastSeen === 0 || now - st.espLastSeen > ESP_WINDOW_MS;
      const serialChanged = serial && serial !== st.espSerial;
      const map = formatNowParts();
      const minuteKey = `${serial}|${map.day}/${map.month} ${map.hour}:${map.minute}`;

      if ((wasOffline || serialChanged) && minuteKey !== st.lastSerialLogKey) {
        const redeTxt = nextSsid ? ` [${nextSsid}]` : "";
        await pushHistory(
          `Serial ${serial}${redeTxt} conectou - ${map.hour}:${map.minute} (${map.day}/${map.month})`
        );
      }

      const appOnline = st.appLastSeen > 0 && now - st.appLastSeen <= APP_WINDOW_MS;
      const abrir = Boolean(st.pendingOpen);
      const seq = st.lastSeq || now;

      await patchState({
        espOnline: true,
        espSsid: nextSsid,
        espSerial: serial,
        espLastSeen: now,
        lastSerialLogKey: minuteKey,
        pendingOpen: abrir ? false : st.pendingOpen,
        comando: abrir ? "IDLE" : st.comando || "IDLE"
      });

      return res.status(200).json({
        ok: true,
        open: abrir,
        abrir,
        comando: abrir ? "ABRIR" : "IDLE",
        seq,
        online: true,
        appOnline,
        ssid: nextSsid,
        wifi: nextSsid,
        serial,
        readyToOpen: !abrir,
        storage: USE_SUPABASE ? "supabase" : "memory",
        storageWarning: lastStorageError || undefined,
        reason: abrir ? "APP" : "IDLE"
      });
    }

    return res.status(200).json({
      ok: true,
      status: "API Portao 4BPM Online",
      storage: USE_SUPABASE ? "supabase" : "memory"
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message || String(err) });
  }
}
