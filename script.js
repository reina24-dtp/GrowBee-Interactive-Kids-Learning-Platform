/* ════════════════════════════════════════
   DATABASE — localStorage dengan struktur
   reatif_accounts: { email: {nama, passHash, children:[]} }
   reatif_session: { email, nama, passHash }  ← persistent login
════════════════════════════════════════ */
const DB = {
  getSession(){ try{ return JSON.parse(localStorage.getItem('reatif_session')||'null'); }catch(e){return null;} },
  setSession(d){ localStorage.setItem('reatif_session', JSON.stringify(d)); },
  clearSession(){ localStorage.removeItem('reatif_session'); },
  hashPass(p){
    let h=0; for(let i=0;i<p.length;i++){h=((h<<5)-h)+p.charCodeAt(i);h|=0;}
    return h.toString(36);
  },
  _key(email){ return email.replace(/[^a-zA-Z0-9]/g,'_'); },

  /* Tunggu Firebase siap, max 5 detik */
  _waitFb(){
    return new Promise((res,rej)=>{
      if(window.__fbReady){ res(); return; }
      let t=0;
      const iv=setInterval(()=>{
        if(window.__fbReady){ clearInterval(iv); res(); }
        else if((t+=100)>5000){ clearInterval(iv); rej(new Error('Firebase timeout')); }
      },100);
    });
  },

  async saveParent(email, data){
    if(!email) return;
    const key = this._key(email);
    // Simpan email asli di dalam data agar bisa login tanpa email
    const dataWithEmail = {...data, email};
    // Simpan ke localStorage SYNCHRONOUS — pasti berhasil, langsung tersedia
    try{ localStorage.setItem('reatif_bk_'+key, JSON.stringify(dataWithEmail)); }catch(_){}
    // Simpan ke Firestore background
    try{
      await this._waitFb();
      await window.__fsetDoc(window.__fdoc(window.__fdb,'users',key), dataWithEmail);
    }catch(e){ console.error('[DB.saveParent] cloud error:',e.message); }
  },

  async getParent(email){
    const key = this._key(email);
    console.log('[DB.getParent] email:', email, 'key:', key);
    try{
      await this._waitFb();
      const snap = await window.__fgetDoc(window.__fdoc(window.__fdb,'users',key));
      if(snap.exists()){
        const data = snap.data();
        console.log('[DB.getParent] ✅ From Firestore, children:', data.children?.length);
        try{ localStorage.setItem('reatif_bk_'+key, JSON.stringify(data)); }catch(_){}
        return data;
      } else {
        console.log('[DB.getParent] ⚠️ Doc tidak ada di Firestore, key:', key);
      }
    }catch(e){ console.error('[DB.getParent] ❌ cloud error:',e); }
    const b=localStorage.getItem('reatif_bk_'+key);
    if(b){ console.log('[DB.getParent] 📦 From localStorage backup'); return JSON.parse(b); }
    console.log('[DB.getParent] ❌ Tidak ada data sama sekali');
    return null;
  },

  async getAccounts(){
    const all={};
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(k&&k.startsWith('reatif_bk_')){
        try{ all[k.replace('reatif_bk_','')]=JSON.parse(localStorage.getItem(k)); }catch(_){}
      }
    }
    return all;
  }
};

/* ════════════════════════════════════════
   AUTH STATE
════════════════════════════════════════ */
let _currentParent = null;
let _rawPass       = '';        // simpan plain pass untuk verifikasi PIN portal
let _activeChildIdx= 0;
let _pinCb         = null;
const ADD_AV_LIST  = ['🐻','🦁','🐰','🐼','🦊','🐸','🐯','🐨','🐧','🦄'];
let _addAvIdx=0;

function initAuth(){
  // Landing langsung tampil
  document.getElementById('landing').classList.remove('hidden');
  document.getElementById('landing').style.display='block';

  const sess = DB.getSession();
  if(sess?.email){
    // Baca localStorage SEKARANG (sinkron, tanpa delay) — tidak perlu tunggu Firebase
    const key = sess.email.replace(/[^a-zA-Z0-9]/g,'_');
    let parentData = null;
    try{
      const bk = localStorage.getItem('reatif_bk_'+key);
      if(bk) parentData = JSON.parse(bk);
    }catch(_){}

    if(parentData){
      // Langsung set state & tampilkan welcome popup tanpa delay
      _currentParent = parentData;
      _rawPass = sess.rawPass || '';

      const mainBtn    = document.getElementById('welcomeMainBtn');
      const ghostBtn   = document.getElementById('welcomeGhostBtn');
      const welcomeSub = document.getElementById('welcomeSub');
      const nama = _currentParent.nama || sess.email.split('@')[0];

      if(welcomeSub) welcomeSub.textContent = 'Selamat datang kembali! Kamu sudah login. 🎉';
      if(mainBtn){
        mainBtn.textContent = '✅ Lanjutkan sebagai ' + nama;
        mainBtn.onclick = exploreFirst;
      }
      if(ghostBtn){
        ghostBtn.textContent = '🔄 Ganti Akun';
        ghostBtn.onclick = showAuthGate;
      }

      // Sync Firebase di background — update _currentParent tanpa ganggu UI
      DB.getParent(sess.email).then(fresh=>{
        if(fresh){ _currentParent = fresh; }
      }).catch(()=>{});

      // Restore state halaman — langsung tanpa animasi berpindah
      const savedView  = sessionStorage.getItem('reatif_view');
      const savedMode  = sessionStorage.getItem('reatif_mode') || 'huruf';
      const savedChild = sessionStorage.getItem('reatif_child');
      const savedAv    = sessionStorage.getItem('reatif_childav') || '🐻';

      if(savedView === 'dashboard' && savedChild){
        // Sembunyikan welcome popup sebelum render agar tidak ada kilatan
        document.getElementById('welcomePopup').classList.add('gone');
        document.getElementById('landing').style.display = 'none';
        // Set data anak
        localStorage.setItem('reatif_childname', savedChild);
        localStorage.setItem('reatif_childav', savedAv);
        // Update sidebar UI
        document.getElementById('sbUname').textContent  = savedAv + ' ' + savedChild;
        document.getElementById('sbAvatar').textContent = savedAv;
        document.getElementById('dtUser').textContent   = savedAv;
        // Buka dashboard langsung
        const db = document.getElementById('dashboard');
        db.style.display = 'flex'; db.classList.add('show');
        document.body.style.overflow = 'hidden';
        const bar = document.getElementById('streakDailyBar');
        if(bar) bar.style.display = 'flex';
        // Setup canvas & mode setelah DOM siap
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          setupCanvas(); buildPalette();
          switchMode(savedMode);
          if(savedMode!=='jodoh'){ drawBgGrid(); drawGuide(); }
          initStreakForChild();
        }));
      } else if(savedView === 'portal'){
        // Restore portal langsung — sudah terautentikasi di session, tidak perlu pin lagi
        document.getElementById('welcomePopup').classList.add('gone');
        const portal = document.getElementById('parentPortal');
        portal.style.cssText = "display:flex;position:fixed;inset:0;z-index:9999;background:#F0F4F8;overflow:hidden;font-family:'Nunito',sans-serif;";
        document.body.style.overflow = 'hidden';
        _loadParentPortal();
      }
    }
  }
  // Welcome popup selalu tampil saat pertama buka (kecuali ada state yang direstore)
}

function showAuthGate(){
  document.getElementById('welcomePopup').classList.add('gone');
  document.getElementById('authGate').classList.remove('gone');
  const sess = DB.getSession();
  if(sess) document.getElementById('loginEmail').value = sess.email||'';
}

function closeAuthGate(){
  document.getElementById('authGate').classList.add('gone');
  // Tampilkan welcome popup kembali jika belum login
  if(!_currentParent){
    document.getElementById('welcomePopup').classList.remove('gone');
  }
}

function exploreFirst(){
  // Tutup welcome popup, bisa lihat landing tapi belum login
  document.getElementById('welcomePopup').classList.add('gone');
}

function requireLogin(msg){
  // Dipanggil saat user belum login tapi coba akses fitur
  showToast(msg||'👨‍👩‍👧 Login dulu ya! Klik tombol Masuk di atas.');
  setTimeout(()=>{ showAuthGate(); }, 800);
}

function skipToLanding(){
  document.getElementById('authGate').classList.add('gone');
}

/* ════════════════════════════════════════
   AUTH TAB SWITCH
════════════════════════════════════════ */
function switchAuthTab(tab){
  const isMasuk = tab==='masuk';
  document.getElementById('tabMasuk').classList.toggle('active',isMasuk);
  document.getElementById('tabDaftar').classList.toggle('active',!isMasuk);
  document.getElementById('formMasuk').style.display  = isMasuk?'block':'none';
  document.getElementById('formDaftar').style.display = isMasuk?'none':'block';
  document.getElementById('loginErr').textContent='';
  document.getElementById('regErr').textContent='';
}

/* ════════════════════════════════════════
   DAFTAR
════════════════════════════════════════ */
async function doRegister(){
  const nama  = document.getElementById('regNama').value.trim();
  const email = document.getElementById('regEmail').value.trim().toLowerCase();
  const pass  = document.getElementById('regPass').value;
  const anak1 = document.getElementById('regAnak').value.trim();
  const errEl = document.getElementById('regErr');
  errEl.textContent='';

  if(!nama)              { errEl.textContent='⚠️ Tulis nama orang tua dulu!'; return; }
  if(!email.includes('@')){ errEl.textContent='⚠️ Email tidak valid!'; return; }
  if(pass.length<4)      { errEl.textContent='⚠️ Password minimal 4 karakter!'; return; }

  const exists = await DB.getParent(email);
  if(exists)    { errEl.textContent='⚠️ Email sudah terdaftar. Coba masuk!'; return; }

  const children = anak1 ? [{id:Date.now()+'',name:anak1,av:'🐻',history:[]}] : [];
  const parentData = { nama, passHash: DB.hashPass(pass), children };
  console.log('[REGISTER] Saving with email:', email, 'key akan jadi:', email.replace(/[^a-zA-Z0-9]/g,'_'));
  console.log('[REGISTER] parentData:', JSON.stringify(parentData));
  await DB.saveParent(email, parentData);
  DB.setSession({ email, nama, rawPass: pass });
  console.log('[REGISTER] Session saved, email in session:', DB.getSession()?.email);

  _currentParent = parentData;
  _rawPass = pass;
  showToast(`🎉 Akun berhasil dibuat! Selamat datang, ${nama}!`);
  _enterApp();
  // Kalau ortu isi nama anak saat daftar, buka child login — chip langsung muncul
  if(anak1){
    setTimeout(()=>openChildLogin(), 300);
  }
}

/* ════════════════════════════════════════
   LOGIN (cukup password, email opsional)
   Jika ada session, skip email — cukup password
════════════════════════════════════════ */
async function doLogin(){
  const emailInput = document.getElementById('loginEmail').value.trim().toLowerCase();
  const pass       = document.getElementById('loginPass').value;
  const errEl      = document.getElementById('loginErr');
  errEl.textContent='';

  if(!pass){ errEl.textContent='⚠️ Masukkan password!'; return; }

  let found = null;
  if(emailInput){
    const acc = await DB.getParent(emailInput);
    if(acc && DB.hashPass(pass)===acc.passHash) found={email:emailInput,...acc};
  } else {
    // Cari dari localStorage backup berdasarkan password saja
    const accounts = await DB.getAccounts();
    // Setiap entry menyimpan email asli di dalam datanya
    const match = Object.entries(accounts).find(([k,a])=>a&&DB.hashPass(pass)===a.passHash);
    if(match){
      // Email asli tersimpan di dalam data akun, bukan di key
      const matchEmail = match[1].email || match[0]; // fallback ke key jika tidak ada
      found = {email: matchEmail, ...match[1]};
    }
  }

  if(!found){ errEl.textContent='❌ Email atau password salah!'; return; }

  _currentParent = await DB.getParent(found.email);
  _rawPass = pass;
  DB.setSession({ email:found.email, nama:found.nama, rawPass: pass });
  showToast(`👋 Halo ${found.nama}! Selamat datang kembali!`);
  _enterApp();
}

function _enterApp(){
  document.getElementById('authGate').classList.add('gone');
  document.getElementById('welcomePopup').classList.add('gone');
}

/* startMode — dipanggil dari tombol Mulai di landing page */
let _pendingMode = null;
function startMode(m){
  _pendingMode = m;
  if(!_currentParent){
    requireLogin('👨‍👩‍👧 Orang tua harus login dulu untuk mulai belajar!');
    return;
  }
  // Selalu buka child login agar anak pilih/konfirmasi identitasnya sendiri
  openChildLogin();
}

/* ════════════════════════════════════════
   PORTAL ORANG TUA — dibuka dengan password
════════════════════════════════════════ */
function openParentPinFromNav(){
  if(!_currentParent){ requireLogin('👨‍👩‍👧 Login dulu untuk masuk Portal Orang Tua!'); return; }
  document.getElementById('pinModalTitle').textContent = '🔒 Portal Orang Tua';
  document.getElementById('pinModalSub').textContent   = 'Masukkan password kamu untuk masuk';
  document.getElementById('pinInput').value='';
  document.getElementById('pinErr').textContent='';
  _pinCb = 'portal';
  document.getElementById('pinOverlay').classList.add('show');
  setTimeout(()=>document.getElementById('pinInput').focus(),300);
}

function closePinModal(){
  document.getElementById('pinOverlay').classList.remove('show');
  document.getElementById('pinInput').value='';
  document.getElementById('pinErr').textContent='';
  _pinCb=null;
}
function togglePinEye(){
  const inp=document.getElementById('pinInput');
  const eye=document.getElementById('pinEye');
  inp.type=inp.type==='password'?'text':'password';
  eye.textContent=inp.type==='password'?'👁️':'🙈';
}
function pinOk(){
  const typed=document.getElementById('pinInput').value;
  if(!typed){ document.getElementById('pinErr').textContent='Ketik password dulu!'; return; }
  const isCorrect = typed===_rawPass || (_currentParent && DB.hashPass(typed)===_currentParent.passHash);
  if(isCorrect){
    // Tutup pin overlay dulu
    document.getElementById('pinOverlay').classList.remove('show');
    document.getElementById('pinInput').value='';
    document.getElementById('pinErr').textContent='';
    const cb = _pinCb;
    _pinCb = null;
    // Buka portal setelah overlay hilang
    if(cb==='portal'){
      setTimeout(()=>{
        const portal = document.getElementById('parentPortal');
        portal.style.cssText = 'display:flex;position:fixed;inset:0;z-index:9999;background:#F0F4F8;overflow:hidden;font-family:\'Nunito\',sans-serif;';
        document.body.style.overflow='hidden';
        // Simpan state portal agar bisa restore setelah refresh
        sessionStorage.setItem('reatif_view', 'portal');
        _loadParentPortal();
      }, 50);
    } else if(typeof cb==='function'){
      cb();
    }
  } else {
    document.getElementById('pinErr').textContent='❌ Password salah, coba lagi!';
    document.getElementById('pinInput').value='';
    const m=document.querySelector('.pin-modal');
    m.style.animation='none'; void m.offsetWidth; m.style.animation='pinShake .4s';
    setTimeout(()=>document.getElementById('pinInput').focus(),420);
  }
}

/* ════════════════════════════════════════
   CHILD LOGIN
════════════════════════════════════════ */
let clAv='🐻';
function openChildLogin(){
  if(!_currentParent){ showToast('⚠️ Orang tua harus login dulu!'); return; }

  // Gunakan _currentParent dari memory — ini selalu up-to-date
  // (diupdate setiap doAddChild, doChildLogin, doLogin, doRegister)
  const children = _currentParent.children||[];
  const sec   = document.getElementById('clSaved');
  const chips = document.getElementById('clChips');
  chips.innerHTML = '';

  if(children.length){
    sec.style.display = 'block';
    children.slice(0,8).forEach(p=>{
      const el = document.createElement('div');
      el.className = 'cl-chip';
      el.innerHTML = `<span>${p.av||'🐻'}</span><span>${p.name}</span>`;
      el.onclick = ()=>{
        document.getElementById('childLoginOverlay').classList.remove('show');
        _startChild(p.av||'🐻', p.name);
        if(_pendingMode){ setTimeout(()=>{ switchMode(_pendingMode); _pendingMode=null; },300); }
      };
      chips.appendChild(el);
    });
  } else {
    sec.style.display = 'none';
  }

  clAv = '🐻';
  document.querySelectorAll('.cl-av').forEach((a,i)=>a.classList.toggle('sel', i===0));
  document.getElementById('clBtnAv').textContent  = '🐻';
  document.getElementById('clName').value          = '';
  document.getElementById('clBtnTxt').textContent  = 'Ayo Mulai Menggambar!';
  document.getElementById('childLoginOverlay').classList.add('show');
  setTimeout(()=>document.getElementById('clName').focus(), 400);
}
function clPickAv(el,av){
  clAv=av;
  document.querySelectorAll('.cl-av').forEach(a=>a.classList.remove('sel'));
  el.classList.add('sel');
  document.getElementById('clBtnAv').textContent=av;
}
function clUpdateBtn(){
  const n=document.getElementById('clName').value.trim();
  document.getElementById('clBtnTxt').textContent=n?`Halo ${n}! Ayo Mulai!`:'Ayo Mulai Menggambar!';
}
async function doChildLogin(){
  const name  = document.getElementById('clName').value.trim() || 'Petualang Kecil';
  const email = DB.getSession()?.email;

  if(_currentParent){
    _currentParent.children = _currentParent.children||[];
    const exists = _currentParent.children.find(c=>c.name===name);
    if(!exists){
      // Anak baru → tambah ke daftar anak ortu otomatis
      _currentParent.children.push({id:Date.now()+'',name,av:clAv,history:[]});
    } else {
      // Update avatar
      exists.av = clAv;
    }
    // Simpan — ini update _currentParent di memory + localStorage + Firestore
    if(email) await DB.saveParent(email, _currentParent);
  }

  document.getElementById('childLoginOverlay').classList.remove('show');
  _startChild(clAv, name);
  if(_pendingMode){ setTimeout(()=>{ switchMode(_pendingMode); _pendingMode=null; },300); }
}
function _startChild(av,name){
  localStorage.setItem('reatif_childname',name);
  localStorage.setItem('reatif_childav',av);
  document.getElementById('sbUname').textContent=`${av} ${name}`;
  document.getElementById('sbAvatar').textContent=av;
  document.getElementById('dtUser').textContent=av;
  showToast(`${av} Halo ${name}! Selamat datang! 🎉`);
  openDashboard('huruf');
  speak(`Halo ${name}! Ayo kita menggambar bersama!`);
  setTimeout(initStreakForChild, 400);
}

/* ════════════════════════════════════════
   PORTAL PARENT
════════════════════════════════════════ */
/* ════════════════════════════════════════
   DASHBOARD PORTAL ORANG TUA — FULL
════════════════════════════════════════ */
let _ppCurrentFilter = 'all';

async function _loadParentPortal(){
  if(!_currentParent) return;
  const sess  = DB.getSession();
  const email = sess?.email||'';
  // Refresh data dari DB
  if(email){ const fresh = await DB.getParent(email); if(fresh) _currentParent = fresh; }

  // Set nama & email
  const nama = _currentParent.nama||email.split('@')[0];
  document.getElementById('ppParentName').textContent  = nama;
  document.getElementById('ppParentEmail').textContent = email;
  document.getElementById('ppWelcomeName').textContent = nama;

  // Build child selector di topbar
  _ppBuildChildSelector();

  // Refresh semua page
  _ppRefreshAll();

  // Tampilkan halaman overview
  ppShowPage('overview');
}

function _ppBuildChildSelector(){
  const sel = document.getElementById('ppChildSelector'); sel.innerHTML='';
  const children = _currentParent.children||[];
  children.forEach((child,i)=>{
    const btn = document.createElement('button');
    const active = i===_activeChildIdx;
    btn.style.cssText = `display:flex;align-items:center;gap:6px;padding:6px 14px;border-radius:50px;border:2px solid ${active?'#3B82F6':'#E2E8F0'};background:${active?'#EFF6FF':'#fff'};color:${active?'#1D4ED8':'#475569'};font-weight:800;font-size:13px;cursor:pointer;font-family:'Nunito',sans-serif;transition:all .2s;`;
    btn.innerHTML = `<span>${child.av||'🧒'}</span><span>${child.name}</span>`;
    btn.onclick = ()=>{ _activeChildIdx=i; _ppBuildChildSelector(); _ppRefreshAll(); };
    sel.appendChild(btn);
  });
}

function _ppRefreshAll(){
  const children = _currentParent.children||[];
  const child = children[_activeChildIdx];
  const h = (child ? (child.history||[]) : []).map(x=>({ ...x, label: (x.label && x.label!=='undefined') ? x.label : (x.mode==='jodoh' ? 'Jodohkan' : x.item||x.mode||'-'), item: (x.item && x.item!=='undefined') ? x.item : (x.mode||'-') }));

  const mE={huruf:'🔤',angka:'🔢',kata:'📝',bentuk:'🔷',gambar:'🖼️',jodoh:'🔗'};
  const mL={huruf:'Huruf',angka:'Angka',kata:'Kata',bentuk:'Bentuk',gambar:'Gambar',jodoh:'Jodohkan'};
  const mCol={huruf:'#3B82F6',angka:'#10B981',kata:'#EC4899',bentuk:'#F59E0B',gambar:'#8B5CF6',jodoh:'#F97316'};
  const mMax={huruf:8,angka:10,kata:6,bentuk:6,gambar:6,jodoh:6};

  // ── Streak stat for portal ──
  if(child){
    const childKey = 'reatif_streak_'+(child.name||'default').replace(/\s+/g,'_');
    let streakData = {count:0};
    try{ const r=localStorage.getItem(childKey); if(r) streakData=JSON.parse(r); }catch(e){}
    const pet = _getPetForStreak(streakData.count);
    const ppSS  = document.getElementById('ppStatStreak');
    const ppSSP = document.getElementById('ppStatStreakPet');
    if(ppSS)  ppSS.textContent  = streakData.count;
    if(ppSSP) ppSSP.textContent = pet.emoji+' '+pet.name;
  }

  // ── Stat numbers ──
  const ts  = h.reduce((a,x)=>a+x.stars,0);
  const td  = h.length;
  const pf  = h.filter(x=>x.stars===3).length;
  const aa  = td ? Math.round(h.reduce((a,x)=>a+(x.stars/3)*100,0)/td) : 0;

  ['ppStat1','ovTotalStars'].forEach(id=>{ const el=document.getElementById(id); if(el) el.textContent=ts; });
  ['ppStat2','ovTotalLatihan'].forEach(id=>{ const el=document.getElementById(id); if(el) el.textContent=td; });
  ['ppStat3','ovAkurasi'].forEach(id=>{ const el=document.getElementById(id); if(el) el.textContent=aa+'%'; });
  const s4=document.getElementById('ppStat4'); if(s4) s4.textContent=pf;

  // ── Mode progress bars (overview + progress page) ──
  const mpEl = document.getElementById('ppModeProgress');
  if(mpEl){
    mpEl.innerHTML='';
    ['huruf','angka','kata','bentuk','gambar','jodoh'].forEach(m=>{
      const mh  = h.filter(x=>x.mode===m);
      const ms  = mh.reduce((a,x)=>a+x.stars,0);
      const pct = Math.min(100, Math.round(ms/(mMax[m]*3)*100));
      const done= new Set(mh.map(x=>x.item)).size;
      mpEl.innerHTML += `
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="width:32px;height:32px;border-radius:10px;background:${mCol[m]}22;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;">${mE[m]}</div>
          <div style="flex:1;">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
              <span style="font-size:13px;font-weight:800;color:#374151;">${mL[m]}</span>
              <span style="font-size:11px;font-weight:700;color:#94A3B8;">${done}/${mMax[m]} materi · ${ms}⭐</span>
            </div>
            <div style="background:#F1F5F9;border-radius:50px;height:10px;overflow:hidden;position:relative;">
              <div style="height:100%;width:${pct}%;background:${mCol[m]};border-radius:50px;transition:width .6s ease;"></div>
            </div>
          </div>
          <div style="font-size:13px;font-weight:900;color:${mCol[m]};width:38px;text-align:right;">${pct}%</div>
        </div>`;
    });
  }

  // ── Progress page cards ──
  const pcEl = document.getElementById('ppProgressCards');
  if(pcEl){
    pcEl.innerHTML='';
    ['huruf','angka','kata','bentuk','gambar','jodoh'].forEach(m=>{
      const mh   = h.filter(x=>x.mode===m);
      const ms   = mh.reduce((a,x)=>a+x.stars,0);
      const pct  = Math.min(100, Math.round(ms/(mMax[m]*3)*100));
      const done = new Set(mh.map(x=>x.item)).size;
      const pf2  = mh.filter(x=>x.stars===3).length;
      const aa2  = mh.length ? Math.round(mh.reduce((a,x)=>a+(x.stars/3)*100,0)/mh.length) : 0;
      const grade = pct>=80?'Hebat! 🌟':pct>=50?'Bagus! 👍':pct>=20?'Terus berlatih 💪':'Belum mulai 📝';
      pcEl.innerHTML += `
        <div style="background:#fff;border-radius:20px;padding:22px 24px;box-shadow:0 2px 12px rgba(0,0,0,.06);display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
          <div style="width:64px;height:64px;border-radius:18px;background:${mCol[m]}18;display:flex;align-items:center;justify-content:center;font-size:30px;flex-shrink:0;">${mE[m]}</div>
          <div style="flex:1;min-width:200px;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;flex-wrap:wrap;">
              <span style="font-family:'Fredoka One',sans-serif;font-size:18px;color:#1E293B;">${mL[m]}</span>
              <span style="background:${mCol[m]}22;color:${mCol[m]};font-size:11px;font-weight:800;padding:3px 10px;border-radius:50px;">${grade}</span>
            </div>
            <div style="background:#F1F5F9;border-radius:50px;height:12px;overflow:hidden;margin-bottom:8px;">
              <div style="height:100%;width:${pct}%;background:${mCol[m]};border-radius:50px;transition:width .8s ease;"></div>
            </div>
            <div style="display:flex;gap:16px;flex-wrap:wrap;">
              <span style="font-size:12px;color:#64748B;font-weight:700;">📚 ${done}/${mMax[m]} materi</span>
              <span style="font-size:12px;color:#64748B;font-weight:700;">⭐ ${ms} bintang</span>
              <span style="font-size:12px;color:#64748B;font-weight:700;">🏆 ${pf2}x sempurna</span>
              <span style="font-size:12px;color:#64748B;font-weight:700;">🎯 ${aa2}% akurasi</span>
            </div>
          </div>
          <div style="text-align:center;">
            <div style="font-family:'Fredoka One',sans-serif;font-size:36px;color:${mCol[m]};">${pct}%</div>
            <div style="font-size:11px;color:#94A3B8;font-weight:700;">selesai</div>
          </div>
        </div>`;
    });
  }

  // ── Recent activity (overview 6 item) ──
  const raEl = document.getElementById('ppRecentActivity');
  const naEl = document.getElementById('ppNoActivity');
  if(raEl){
    raEl.innerHTML='';
    if(!h.length){ if(naEl) naEl.style.display='block'; }
    else {
      if(naEl) naEl.style.display='none';
      const bgC={0:'#FFF5F5',1:'#FFF7ED',2:'#EFF6FF',3:'#F0FDF4'};
      const bdC={0:'#FECACA',1:'#FED7AA',2:'#BFDBFE',3:'#BBF7D0'};
      const ago=ts2=>{const d=Math.floor((Date.now()-ts2)/1000);if(d<60)return'Baru saja';if(d<3600)return Math.floor(d/60)+' mnt lalu';if(d<86400)return Math.floor(d/3600)+' jam lalu';return Math.floor(d/86400)+' hari lalu';};
      const starStr=n=>'⭐'.repeat(n)+'☆'.repeat(3-n);
      h.slice(0,6).forEach(x=>{
        raEl.innerHTML+=`<div style="display:flex;align-items:center;gap:10px;padding:9px 12px;background:${bgC[x.stars]};border:1.5px solid ${bdC[x.stars]};border-radius:12px;">
          <div style="font-size:18px;">${mE[x.mode]}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:13px;font-weight:800;color:#1E293B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${x.label}</div>
            <div style="font-size:11px;color:#64748B;font-weight:600;">${x.modeLabel} · ${ago(x.time)}</div>
          </div>
          <div style="font-size:13px;white-space:nowrap;">${starStr(x.stars)}</div>
        </div>`;
      });
    }
  }

  // ── History full list ──
  _ppRenderHistory(h, _ppCurrentFilter, mE);

  // ── Children cards ──
  _ppRenderChildrenCards(children, mE, mL);

  // ── Achievements ──
  _ppRenderAchievements(h, ts, td, pf, aa, mE, mL);
}

function _ppRenderHistory(h, filter, mE){
  const hlEl = document.getElementById('ppHistoryList');
  const nhEl = document.getElementById('ppNoHistory');
  if(!hlEl) return;
  const filtered = filter==='all' ? h : h.filter(x=>x.mode===filter);
  hlEl.innerHTML='';
  if(!filtered.length){ if(nhEl) nhEl.style.display='block'; return; }
  if(nhEl) nhEl.style.display='none';
  const bgC={0:'#FFF5F5',1:'#FFF7ED',2:'#EFF6FF',3:'#F0FDF4'};
  const bdC={0:'#FECACA',1:'#FED7AA',2:'#BFDBFE',3:'#BBF7D0'};
  const lcC={0:'#EF4444',1:'#F59E0B',2:'#3B82F6',3:'#10B981'};
  const ago=ts2=>{const d=Math.floor((Date.now()-ts2)/1000);if(d<60)return'Baru saja';if(d<3600)return Math.floor(d/60)+' mnt lalu';if(d<86400)return Math.floor(d/3600)+' jam lalu';return Math.floor(d/86400)+' hari lalu';};
  const starStr=n=>'⭐'.repeat(n)+'☆'.repeat(3-n);
  filtered.slice(0,100).forEach(x=>{
    hlEl.innerHTML+=`<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:#fff;border:1.5px solid ${bdC[x.stars]};border-radius:14px;border-left:4px solid ${lcC[x.stars]};box-shadow:0 1px 4px rgba(0,0,0,.04);">
      <div style="width:36px;height:36px;border-radius:10px;background:${bgC[x.stars]};display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">${mE[x.mode]}</div>
      <div style="flex:1;">
        <div style="font-size:14px;font-weight:800;color:#1E293B;">${x.label}</div>
        <div style="font-size:12px;color:#64748B;font-weight:600;">${x.modeLabel} · ${ago(x.time)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:16px;">${starStr(x.stars)}</div>
        <div style="font-size:11px;color:${lcC[x.stars]};font-weight:800;">${x.stars===0?'Salah':x.stars===1?'Hampir':x.stars===2?'Bagus':'Sempurna!'}</div>
      </div>
    </div>`;
  });
}

function _ppRenderChildrenCards(children, mE, mL){
  const gcEl = document.getElementById('ppChildrenGrid');
  const ncEl = document.getElementById('ppNoChildren');
  if(!gcEl) return;
  gcEl.innerHTML='';
  if(!children.length){ if(ncEl) ncEl.style.display='block'; return; }
  if(ncEl) ncEl.style.display='none';
  children.forEach((child,i)=>{
    const h   = child.history||[];
    const ts  = h.reduce((a,x)=>a+x.stars,0);
    const td  = h.length;
    const pf  = h.filter(x=>x.stars===3).length;
    const last= h.length ? new Date(h[0].time).toLocaleDateString('id-ID',{day:'numeric',month:'short'}) : 'Belum pernah';
    const active = i===_activeChildIdx;
    gcEl.innerHTML+=`
      <div onclick="_activeChildIdx=${i};_ppBuildChildSelector();_ppRefreshAll();" style="background:#fff;border-radius:20px;padding:22px;box-shadow:0 2px 12px rgba(0,0,0,.06);cursor:pointer;border:2.5px solid ${active?'#3B82F6':'transparent'};transition:all .25s;" onmouseover="this.style.transform='translateY(-4px)';this.style.boxShadow='0 8px 24px rgba(0,0,0,.1)'" onmouseout="this.style.transform='';this.style.boxShadow='0 2px 12px rgba(0,0,0,.06)'">
        <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
          <div style="width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#BAE6FD,#3B82F6);display:flex;align-items:center;justify-content:center;font-size:26px;flex-shrink:0;">${child.av||'🧒'}</div>
          <div style="flex:1;">
            <div style="font-family:'Fredoka One',sans-serif;font-size:18px;color:#1E293B;">${child.name}</div>
            <div style="font-size:11px;color:#94A3B8;font-weight:600;">Terakhir: ${last}</div>
          </div>
          <button onclick="event.stopPropagation();_ppDeleteChild(${i})" style="width:28px;height:28px;border-radius:50%;border:1.5px solid #FECACA;background:#FFF5F5;color:#EF4444;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;" title="Hapus">🗑</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
          <div style="background:#EFF6FF;border-radius:12px;padding:10px;text-align:center;">
            <div style="font-family:'Fredoka One',sans-serif;font-size:20px;color:#1D4ED8;">${ts}</div>
            <div style="font-size:10px;color:#3B82F6;font-weight:800;">⭐ Bintang</div>
          </div>
          <div style="background:#F0FDF4;border-radius:12px;padding:10px;text-align:center;">
            <div style="font-family:'Fredoka One',sans-serif;font-size:20px;color:#059669;">${td}</div>
            <div style="font-size:10px;color:#10B981;font-weight:800;">✏️ Latihan</div>
          </div>
          <div style="background:#F5F3FF;border-radius:12px;padding:10px;text-align:center;">
            <div style="font-family:'Fredoka One',sans-serif;font-size:20px;color:#7C3AED;">${pf}</div>
            <div style="font-size:10px;color:#8B5CF6;font-weight:800;">🏆 Sempurna</div>
          </div>
        </div>
        ${active?'<div style="margin-top:12px;text-align:center;font-size:12px;font-weight:800;color:#3B82F6;">✅ Sedang dipantau</div>':''}
      </div>`;
  });
}

function _ppRenderAchievements(h, ts, td, pf, aa, mE, mL){
  const achEl = document.getElementById('ppAchievements'); if(!achEl) return;
  const childrenList = _currentParent ? (_currentParent.children||[]) : [];
  const activeChild  = childrenList[_activeChildIdx] || null;
  const badges = [
    {id:'first',icon:'🌟',name:'Langkah Pertama',desc:'Selesaikan latihan pertama',unlock:td>=1},
    {id:'star10',icon:'⭐',name:'Kolektor Bintang',desc:'Kumpulkan 10 bintang',unlock:ts>=10},
    {id:'star50',icon:'🌠',name:'Pemburu Bintang',desc:'Kumpulkan 50 bintang',unlock:ts>=50},
    {id:'perf3',icon:'🏆',name:'Sempurna Tiga',desc:'Raih 3 bintang 3 kali',unlock:pf>=3},
    {id:'perf10',icon:'👑',name:'Maestro Kecil',desc:'Raih 3 bintang 10 kali',unlock:pf>=10},
    {id:'huruf',icon:'🔤',name:'Ahli Huruf',desc:'Selesaikan semua huruf',unlock:new Set(h.filter(x=>x.mode==='huruf').map(x=>x.item)).size>=8},
    {id:'angka',icon:'🔢',name:'Jago Angka',desc:'Selesaikan semua angka',unlock:new Set(h.filter(x=>x.mode==='angka').map(x=>x.item)).size>=10},
    {id:'acc80',icon:'🎯',name:'Tepat Sasaran',desc:'Akurasi rata-rata ≥ 80%',unlock:aa>=80},
    {id:'lat20',icon:'💪',name:'Rajin Berlatih',desc:'20 latihan selesai',unlock:td>=20},
    {id:'allaround',icon:'🦄',name:'Serba Bisa',desc:'Main semua 6 mode',unlock:new Set(h.map(x=>x.mode)).size>=6},
    {id:'streak1', icon:'🔥',name:'Api Pertama',   desc:'Streak 1 hari pertama',         unlock:_getStreakForChild(activeChild)>=1},
    {id:'streak3', icon:'🐥',name:'Anak Ayam Imut',desc:'Streak 3 hari berturut-turut',  unlock:_getStreakForChild(activeChild)>=3},
    {id:'streak7', icon:'🐦',name:'Burung Kecil',  desc:'Streak 7 hari berturut-turut',  unlock:_getStreakForChild(activeChild)>=7},
    {id:'streak14',icon:'🦋',name:'Kupu Cantik',   desc:'Streak 14 hari berturut-turut', unlock:_getStreakForChild(activeChild)>=14},
    {id:'streak30',icon:'🦄',name:'Unicorn Ajaib', desc:'Streak 30 hari berturut-turut', unlock:_getStreakForChild(activeChild)>=30},
  ];
  achEl.innerHTML='';
  badges.forEach(b=>{
    achEl.innerHTML+=`
      <div style="background:#fff;border-radius:18px;padding:20px;box-shadow:0 2px 10px rgba(0,0,0,.06);text-align:center;border:2px solid ${b.unlock?'#FCD34D':'#F1F5F9'};transition:all .2s;opacity:${b.unlock?1:.45};">
        <div style="font-size:44px;margin-bottom:10px;filter:${b.unlock?'none':'grayscale(1)'};">${b.icon}</div>
        <div style="font-weight:900;font-size:14px;color:${b.unlock?'#1E293B':'#94A3B8'};margin-bottom:4px;">${b.name}</div>
        <div style="font-size:11px;color:#94A3B8;font-weight:600;line-height:1.5;">${b.desc}</div>
        ${b.unlock?'<div style="margin-top:8px;font-size:11px;font-weight:900;color:#D97706;background:#FEF3C7;padding:3px 10px;border-radius:50px;display:inline-block;">✅ Diraih!</div>':'<div style="margin-top:8px;font-size:11px;font-weight:700;color:#CBD5E1;">🔒 Belum diraih</div>'}
      </div>`;
  });
}

/* ── Navigasi halaman dashboard ── */
function ppShowPage(page){
  const pages = ['overview','children','progress','history','achievements'];
  const titles = {
    overview:  {t:'📊 Overview', s:'Ringkasan aktivitas belajar anak'},
    children:  {t:'👶 Daftar Anak', s:'Kelola profil anak yang terdaftar'},
    progress:  {t:'📈 Progres Belajar', s:'Detail kemajuan per mode belajar'},
    history:   {t:'📋 Riwayat Latihan', s:'Semua sesi belajar si kecil'},
    achievements:{t:'🏆 Pencapaian', s:'Badge dan penghargaan yang diraih'},
  };
  pages.forEach(p=>{
    const el=document.getElementById(`ppPage-${p}`);
    if(el) el.style.display = p===page?'block':'none';
    const nav=document.getElementById(`ppNav-${p}`);
    if(nav){
      if(p===page){
        nav.style.background='linear-gradient(135deg,rgba(59,130,246,.3),rgba(99,102,241,.2))';
        nav.style.color='#fff';
        nav.style.border='1px solid rgba(59,130,246,.3)';
      } else {
        nav.style.background='transparent';
        nav.style.color='#94A3B8';
        nav.style.border='none';
      }
    }
  });
  const tt = titles[page]||titles.overview;
  const tEl=document.getElementById('ppPageTitle'); if(tEl) tEl.textContent=tt.t;
  const sEl=document.getElementById('ppPageSub');   if(sEl) sEl.textContent=tt.s;
}

function ppFilterHistory(filter){
  _ppCurrentFilter = filter;
  const filters = ['all','huruf','angka','kata','bentuk','gambar','jodoh'];
  filters.forEach(f=>{
    const btn = document.getElementById(`ppFlt-${f}`);
    if(!btn) return;
    if(f===filter){
      btn.style.background='#1E293B'; btn.style.color='#fff'; btn.style.border='none';
    } else {
      btn.style.background='#fff'; btn.style.color='#64748B'; btn.style.border='2px solid #E2E8F0';
    }
  });
  const child = (_currentParent.children||[])[_activeChildIdx];
  const h = child ? (child.history||[]) : [];
  const mE={huruf:'🔤',angka:'🔢',kata:'📝',bentuk:'🔷',gambar:'🖼️',jodoh:'🔗'};
  _ppRenderHistory(h, filter, mE);
}

function ppOpenAddChild(){
  ppShowPage('children');
  document.getElementById('addChildModal').style.display='block';
  document.getElementById('newChildName').value='';
  _addAvIdx=0;
  document.getElementById('addChildAvPick').textContent=ADD_AV_LIST[0];
  setTimeout(()=>document.getElementById('newChildName').focus(),200);
}
function openAddChild(){ ppOpenAddChild(); }
function cycleAddAvatar(){ _addAvIdx=(_addAvIdx+1)%ADD_AV_LIST.length; document.getElementById('addChildAvPick').textContent=ADD_AV_LIST[_addAvIdx]; }

async function doAddChild(){
  const name = document.getElementById('newChildName').value.trim();
  if(!name){ showToast('⚠️ Tulis nama anak dulu!'); return; }
  _currentParent.children = _currentParent.children||[];
  if(_currentParent.children.find(c=>c.name===name)){ showToast('⚠️ Nama anak sudah ada!'); return; }

  const av = ADD_AV_LIST[_addAvIdx];
  // Tambah ke memory dulu — _currentParent langsung punya data terbaru
  _currentParent.children.push({id:Date.now()+'',name,av,history:[]});

  const email = DB.getSession()?.email;
  if(email) await DB.saveParent(email, _currentParent);
  // Setelah saveParent, localStorage sudah update → chip langsung muncul di openChildLogin

  document.getElementById('addChildModal').style.display='none';
  showToast(`✅ ${av} ${name} ditambahkan! Nama langsung muncul di pilihan anak.`);
  _activeChildIdx = _currentParent.children.length-1;
  _ppBuildChildSelector();
  _ppRefreshAll();
}

async function _ppDeleteChild(idx){
  const child=(_currentParent.children||[])[idx]; if(!child) return;
  if(!confirm(`Hapus ${child.name} dan semua riwayatnya?`)) return;
  _currentParent.children.splice(idx,1);
  const email=DB.getSession()?.email; if(email) await DB.saveParent(email,_currentParent);
  _activeChildIdx=0; _ppBuildChildSelector(); _ppRefreshAll();
  showToast(`🗑 ${child.name} dihapus`);
}
function deleteActiveChild(){ _ppDeleteChild(_activeChildIdx); }

async function clearHistory(){
  if(!confirm('Hapus semua riwayat latihan?')) return;
  const child=(_currentParent&&_currentParent.children||[])[_activeChildIdx];
  if(child){ child.history=[]; const email=DB.getSession()?.email; if(email) await DB.saveParent(email,_currentParent); _ppRefreshAll(); }
  showToast('🗑 Riwayat dihapus');
}
function closeParentPortal(){
  const portal = document.getElementById('parentPortal');
  portal.style.cssText = 'display:none;position:fixed;inset:0;z-index:9999;background:#F0F4F8;overflow:hidden;font-family:\'Nunito\',sans-serif;';
  document.body.style.overflow='';
  sessionStorage.removeItem('reatif_view');
}

async function doLogout(){
  if(!confirm('Yakin mau log out?')) return;
  // Hapus semua state sesi
  DB.clearSession();
  _currentParent = null;
  _rawPass = '';
  _pendingMode = null;
  // Hapus data anak aktif agar tidak bocor ke akun lain
  localStorage.removeItem('reatif_childname');
  localStorage.removeItem('reatif_childav');
  // Hapus state halaman
  sessionStorage.removeItem('reatif_view');
  sessionStorage.removeItem('reatif_mode');
  sessionStorage.removeItem('reatif_child');
  sessionStorage.removeItem('reatif_childav');
  // Tutup portal & dashboard
  closeParentPortal();
  // Kembali ke landing
  const dash = document.getElementById('dashboard');
  if(dash) dash.classList.remove('show');
  const land = document.getElementById('landing');
  if(land){ land.classList.remove('hidden'); land.style.display='block'; }
  // Tampilkan welcome popup lagi
  const wp = document.getElementById('welcomePopup');
  if(wp) wp.classList.remove('gone');
  showToast('👋 Berhasil log out. Sampai jumpa!');
}

/* ════════════════════════════════════════
   RECORD HISTORY
════════════════════════════════════════ */
async function recordResult(stars, jodohLabel){
  let itemDisplay, itemLabel;
  if(mode==='jodoh'){
    itemDisplay = jodohLabel || 'Jodohkan';
    itemLabel   = jodohLabel || 'Jodohkan';
  } else {
    const it=DATA[mode][itemIdx];
    itemDisplay = it ? it.display : mode;
    itemLabel   = it ? it.name   : mode;
  }
  const entry={mode,item:itemDisplay,label:itemLabel,stars,time:Date.now(),
    modeLabel:{huruf:'Huruf',angka:'Angka',kata:'Kata',bentuk:'Bentuk',gambar:'Gambar',jodoh:'Jodohkan'}[mode]};
  const childName=localStorage.getItem('reatif_childname');
  if(childName && _currentParent){
    const ch=_currentParent.children&&_currentParent.children.find(c=>c.name===childName);
    if(ch){ ch.history=ch.history||[]; ch.history.unshift(entry); if(ch.history.length>200)ch.history.pop(); }
    const email=DB.getSession()?.email; if(email) await DB.saveParent(email,_currentParent);
  }
}

/* ════════════════════════════════════════
   DATA
════════════════════════════════════════ */
const DATA={
  huruf:[
    {id:'A',display:'A',emoji:'🍎',name:'Huruf A',hint:'Seperti tenda segitiga',tips:'Dua garis miring bertemu di atas, lalu garis mendatar di tengah.'},
    {id:'B',display:'B',emoji:'🦋',name:'Huruf B',hint:'Garis lurus + dua punuk',tips:'Garis lurus ke bawah, lalu dua setengah lingkaran di kanan.'},
    {id:'C',display:'C',emoji:'🌙',name:'Huruf C',hint:'Seperti bulan sabit',tips:'Setengah lingkaran terbuka ke kanan.'},
    {id:'D',display:'D',emoji:'🥁',name:'Huruf D',hint:'Garis lurus + perut besar',tips:'Garis lurus ke bawah, lalu setengah lingkaran besar ke kanan.'},
    {id:'E',display:'E',emoji:'🐘',name:'Huruf E',hint:'Tiga garis mendatar',tips:'Satu garis lurus ke bawah, tiga garis mendatar ke kanan.'},
    {id:'I',display:'I',emoji:'🍦',name:'Huruf I',hint:'Garis lurus saja!',tips:'Satu garis lurus dari atas ke bawah.'},
    {id:'O',display:'O',emoji:'⭕',name:'Huruf O',hint:'Lingkaran sempurna',tips:'Buat lingkaran penuh memutar kembali ke titik awal.'},
    {id:'U',display:'U',emoji:'🌂',name:'Huruf U',hint:'Seperti mangkuk',tips:'Dua garis turun, lalu lengkung di bawah menyambung.'},
  ],
  angka:[
    {id:'0',display:'0',emoji:'⭕',name:'Angka 0',hint:'Oval besar!',tips:'Buat bentuk oval besar memutar penuh tanpa putus.'},
    {id:'1',display:'1',emoji:'☝️',name:'Angka 1',hint:'Garis lurus ke bawah',tips:'Satu garis lurus dari atas ke bawah.'},
    {id:'2',display:'2',emoji:'✌️',name:'Angka 2',hint:'Kurva atas + garis bawah',tips:'Kurva di atas, diagonal ke kiri bawah, mendatar ke kanan.'},
    {id:'3',display:'3',emoji:'🤟',name:'Angka 3',hint:'Dua punuk ke kanan',tips:'Dua setengah lingkaran bertumpuk menghadap ke kiri.'},
    {id:'4',display:'4',emoji:'🍀',name:'Angka 4',hint:'L terbalik + garis tegak',tips:'Garis turun, mendatar ke kanan, lalu garis tegak melewatinya.'},
    {id:'5',display:'5',emoji:'🖐️',name:'Angka 5',hint:'Kait + perut bawah',tips:'Garis ke kanan, turun, lalu lingkaran di bawah.'},
    {id:'6',display:'6',emoji:'🎲',name:'Angka 6',hint:'Spiral + lingkaran',tips:'Kurva melingkar dari atas, lalu lingkaran di bagian bawah.'},
    {id:'7',display:'7',emoji:'🍕',name:'Angka 7',hint:'Garis atas + miring',tips:'Garis mendatar di atas, lalu diagonal ke bawah kiri.'},
    {id:'8',display:'8',emoji:'♾️',name:'Angka 8',hint:'Dua lingkaran bertumpuk',tips:'Lingkaran atas kecil, lingkaran bawah lebih besar.'},
    {id:'9',display:'9',emoji:'🎱',name:'Angka 9',hint:'Lingkaran atas + ekor',tips:'Lingkaran di atas, lalu garis melengkung ke bawah.'},
  ],
  kata:[
    {id:'IBU',display:'IBU',emoji:'👩',name:'Kata IBU',hint:'I-B-U',tips:'Tiga huruf: I lurus, B punuk kanan, U mangkuk.'},
    {id:'BUKU',display:'BUKU',emoji:'📚',name:'Kata BUKU',hint:'B-U-K-U',tips:'B punuk, U mangkuk, K kaki, U mangkuk.'},
    {id:'BOLA',display:'BOLA',emoji:'⚽',name:'Kata BOLA',hint:'B-O-L-A',tips:'B, O lingkaran, L lurus+kaki, A tenda.'},
    {id:'MATA',display:'MATA',emoji:'👁️',name:'Kata MATA',hint:'M-A-T-A',tips:'M turun-naik, A tenda, T salib, A tenda.'},
    {id:'KAKI',display:'KAKI',emoji:'🦶',name:'Kata KAKI',hint:'K-A-K-I',tips:'K kaki, A tenda, K kaki, I garis.'},
    {id:'IKAN',display:'IKAN',emoji:'🐟',name:'Kata IKAN',hint:'I-K-A-N',tips:'I lurus, K kaki, A tenda, N dua garis+diagonal.'},
  ],
  bentuk:[
    {id:'lingkaran',display:'⭕',emoji:'⭕',name:'Lingkaran',hint:'Bulat sempurna',tips:'Mulai dari atas, gambar melengkung penuh kembali ke titik awal.'},
    {id:'segitiga', display:'🔺',emoji:'🔺',name:'Segitiga',hint:'Tiga sudut runcing',tips:'Tiga garis: bawah mendatar, kiri naik, kanan turun.'},
    {id:'persegi',  display:'⬜',emoji:'⬜',name:'Persegi',hint:'Empat sisi sama',tips:'Empat garis lurus membentuk kotak sempurna.'},
    {id:'bintang',  display:'⭐',emoji:'⭐',name:'Bintang',hint:'Lima sudut runcing',tips:'Lima sudut bergantian besar dan kecil.'},
    {id:'hati',     display:'❤️',emoji:'❤️',name:'Hati',hint:'Dua punuk + bawah',tips:'Dua setengah lingkaran di atas, bertemu di satu titik bawah.'},
    {id:'diamond',  display:'💎',emoji:'💎',name:'Belah Ketupat',hint:'Wajik 4 sisi',tips:'Empat garis lurus membentuk wajik tegak.'},
  ],
  gambar:[
    {id:'matahari',display:'☀️',emoji:'☀️',name:'Matahari',hint:'Lingkaran + sinar',tips:'Lingkaran di tengah, garis-garis pendek ke semua arah.'},
    {id:'rumah',   display:'🏠',emoji:'🏠',name:'Rumah',hint:'Kotak + atap segitiga',tips:'Kotak besar di bawah, segitiga atap di atas.'},
    {id:'pohon',   display:'🌲',emoji:'🌲',name:'Pohon',hint:'Batang + mahkota',tips:'Garis batang, lalu segitiga atau oval hijau di atas.'},
    {id:'ikan',    display:'🐟',emoji:'🐟',name:'Ikan',hint:'Oval + ekor',tips:'Oval untuk badan, segitiga ekor, titik mata.'},
    {id:'kupu',    display:'🦋',emoji:'🦋',name:'Kupu-Kupu',hint:'Dua pasang sayap',tips:'Badan kecil di tengah, empat sayap di sisi kiri-kanan.'},
    {id:'bunga',   display:'🌸',emoji:'🌸',name:'Bunga',hint:'Putik + kelopak',tips:'Lingkaran putik di tengah, kelopak oval mengelilinginya.'},
  ],
  jodoh:[
    {huruf:'A',kata:'Apel',emoji:'🍎'},{huruf:'B',kata:'Bola',emoji:'⚽'},
    {huruf:'C',kata:'Cicak',emoji:'🦎'},{huruf:'I',kata:'Ikan',emoji:'🐟'},
    {huruf:'K',kata:'Kucing',emoji:'🐱'},{huruf:'M',kata:'Mangga',emoji:'🥭'},
  ]
};
const COLORS=['#1E293B','#EF4444','#3B82F6','#10B981','#F59E0B','#8B5CF6','#EC4899','#F97316','#ffffff'];
const MODE_TITLE={huruf:'🔤 Belajar Huruf',angka:'🔢 Belajar Angka',kata:'📝 Belajar Kata',bentuk:'🔷 Belajar Bentuk',gambar:'🖼️ Belajar Gambar',jodoh:'🔗 Jodohkan Huruf & Kata'};

/* ════════ STATE ════════ */
let mode='huruf',itemIdx=0,tool='pen',color='#1E293B',size=14;
let isDrawing=false,hintOn=false,soundOn=true,totalStars=0;
let lastX=0,lastY=0,matchSelL=null,matchSelR=null,matchedPairs=[];
let confAnimId=null;

/* ════════ SPEECH ════════ */
function speak(txt,rate=0.82){
  if(!soundOn||!window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(txt);
  u.lang='id-ID'; u.rate=rate; u.pitch=1.2;
  const vv=speechSynthesis.getVoices();
  const v=vv.find(x=>x.lang.startsWith('id'))||vv.find(x=>x.lang.startsWith('en'));
  if(v) u.voice=v;
  speechSynthesis.speak(u);
}
window.speechSynthesis&&speechSynthesis.getVoices();

/* ════════ TOAST ════════ */
function showToast(m){
  const t=document.getElementById('toastBar');
  t.textContent=m; t.classList.add('show');
  clearTimeout(t._t); t._t=setTimeout(()=>t.classList.remove('show'),2200);
}

/* ════════ NAVIGATION ════════ */
function openDashboard(m='huruf'){
  if(!_currentParent){ requireLogin('👨‍👩‍👧 Login dulu untuk mulai belajar!'); return; }
  document.getElementById('landing').style.display='none';
  const db=document.getElementById('dashboard');
  db.style.display='flex'; db.classList.add('show');
  document.body.style.overflow='hidden';
  const bar=document.getElementById('streakDailyBar');
  if(bar) bar.style.display='flex';
  switchMode(m);
  // Simpan state halaman agar bisa restore setelah refresh
  sessionStorage.setItem('reatif_view', 'dashboard');
  sessionStorage.setItem('reatif_mode', m);
  sessionStorage.setItem('reatif_child', localStorage.getItem('reatif_childname')||'');
  sessionStorage.setItem('reatif_childav', localStorage.getItem('reatif_childav')||'');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    setupCanvas();
    if(m!=='jodoh'){ drawBgGrid(); drawGuide(); }
  }));
}
function backToLanding(){
  document.getElementById('dashboard').style.display='none';
  document.getElementById('dashboard').classList.remove('show');
  document.getElementById('landing').style.display='block';
  document.body.style.overflow='';
  const bar=document.getElementById('streakDailyBar');
  if(bar) bar.style.display='none';
  // Hapus state dashboard
  sessionStorage.removeItem('reatif_view');
  sessionStorage.removeItem('reatif_mode');
  sessionStorage.removeItem('reatif_child');
  sessionStorage.removeItem('reatif_childav');
  closeSb();
}
function toggleSb(){ document.getElementById('sidebar').classList.toggle('open'); document.getElementById('sbOvM').classList.toggle('show'); }
function closeSb(){ document.getElementById('sidebar').classList.remove('open'); document.getElementById('sbOvM').classList.remove('show'); }
function toggleSound(){
  soundOn=!soundOn;
  document.getElementById('sndBtn').textContent=soundOn?'🔊':'🔇';
  showToast(soundOn?'🔊 Suara nyala':'🔇 Suara mati');
  if(!soundOn) speechSynthesis&&speechSynthesis.cancel();
}

/* ════════ MODE SWITCH ════════ */
function switchMode(m){
  mode=m; itemIdx=0; hintOn=false; matchSelL=null; matchSelR=null; matchedPairs=[];
  document.querySelectorAll('.sb-nav a').forEach(a=>a.classList.remove('active'));
  const sa=document.getElementById('sbl-'+m); if(sa) sa.classList.add('active');
  document.getElementById('dtTitle').textContent=MODE_TITLE[m];
  const dc=document.getElementById('drawCenter');
  const mw=document.getElementById('matchWrap');
  const ms=document.getElementById('modeSide');
  if(m==='jodoh'){
    dc.style.display='none'; mw.classList.add('show'); ms.innerHTML='';
    renderMatch(); speak('Jodohkan huruf dengan kata yang benar!');
  } else {
    dc.style.display='flex'; mw.classList.remove('show');
    buildModeSide(); buildItemTabs(); selectItem(0);
  }
}
function buildModeSide(){
  const sb=document.getElementById('modeSide'); sb.innerHTML='';
  DATA[mode].forEach((it,i)=>{
    const b=document.createElement('button');
    b.className='ms-btn'+(i===0?' sel':''); b.onclick=()=>selectItem(i);
    b.innerHTML=`<span class="ms-ico">${it.emoji}</span><span class="ms-lbl">${it.display}</span>`;
    sb.appendChild(b);
  });
}
function buildItemTabs(){
  const row=document.getElementById('itemTabs'); row.innerHTML='';
  DATA[mode].forEach((it,i)=>{
    const b=document.createElement('button');
    b.className='itab'+(i===0?' active':'');
    b.innerHTML=`${it.emoji} ${it.display}`; b.onclick=()=>selectItem(i);
    row.appendChild(b);
  });
}
function selectItem(i){
  itemIdx=i; hintOn=false;
  document.getElementById('hintBtn').textContent='👁️ Tampilkan Bayangan';
  document.querySelectorAll('.ms-btn').forEach((b,j)=>b.classList.toggle('sel',j===i));
  document.querySelectorAll('.itab').forEach((b,j)=>b.classList.toggle('active',j===i));
  const it=DATA[mode][i];
  document.getElementById('ipBig').textContent=it.display;
  document.getElementById('ipNm').textContent=it.name;
  document.getElementById('ipTb').textContent=it.tips;
  clearDraw(); drawGuide();
  speak(`Sekarang kita menggambar ${it.name}. ${it.tips}`);
}

/* ════════════════════════════════════════
   CANVAS — 3 layer:
   cBg    z=0  → background putih + grid permanen
   cGuide z=1  → ghost letter (hanya saat hintOn)
   cDraw  z=2  → coretan anak
════════════════════════════════════════ */
let dCtx, gCtx, bgCtx;
const cDraw  = document.getElementById('cDraw');
const cGuide = document.getElementById('cGuide');
const cBg    = document.getElementById('cBg');

function setupCanvas(){
  const wr=document.getElementById('canvasWrap');
  const dc=document.getElementById('drawCenter');
  const dcR=dc.getBoundingClientRect();
  // tabs~40 + toolbar~44 + act-row~44 + gaps~36 + streak-bar~40 = ~204px
  const overhead = 204;
  const avW = dcR.width - 24;
  const avH = dcR.height - overhead;
  const sz  = Math.max(180, Math.min(avW, avH, 520));
  cDraw.width=cGuide.width=cBg.width=sz;
  cDraw.height=cGuide.height=cBg.height=sz;
  wr.style.width=sz+'px'; wr.style.height=sz+'px';
  dCtx=cDraw.getContext('2d');
  gCtx=cGuide.getContext('2d');
  bgCtx=cBg.getContext('2d');
  fillBg(); drawBgGrid();
}

/* Background: putih bersih */
function fillBg(){
  if(!dCtx) return;
  dCtx.fillStyle='rgba(0,0,0,0)';
  dCtx.clearRect(0,0,cDraw.width,cDraw.height);
}

/* Grid permanen di layer cBg — persis seperti foto referensi */
function drawBgGrid(){
  if(!bgCtx) return;
  const s=cBg.width;
  bgCtx.clearRect(0,0,s,s);

  // Background putih
  bgCtx.fillStyle='#FFFFFF';
  bgCtx.fillRect(0,0,s,s);

  // Grid lines — warna biru sangat muda seperti di foto
  const GRID_COLOR = 'rgba(186,230,253,0.55)'; // biru langit transparan
  const GRID_SIZE  = Math.round(s/8);           // 8×8 kotak

  bgCtx.strokeStyle = GRID_COLOR;
  bgCtx.lineWidth   = 1;

  // Garis vertikal
  for(let x=GRID_SIZE; x<s; x+=GRID_SIZE){
    bgCtx.beginPath(); bgCtx.moveTo(x,0); bgCtx.lineTo(x,s); bgCtx.stroke();
  }
  // Garis horizontal
  for(let y=GRID_SIZE; y<s; y+=GRID_SIZE){
    bgCtx.beginPath(); bgCtx.moveTo(0,y); bgCtx.lineTo(s,y); bgCtx.stroke();
  }

  // Garis tengah sedikit lebih tegas (seperti di foto — ada garis biru muda lebih jelas di tengah)
  const MID = Math.round(s/2);
  bgCtx.strokeStyle = 'rgba(147,197,253,0.5)';
  bgCtx.lineWidth   = 1.5;
  bgCtx.beginPath(); bgCtx.moveTo(MID,0); bgCtx.lineTo(MID,s); bgCtx.stroke();
  bgCtx.beginPath(); bgCtx.moveTo(0,MID); bgCtx.lineTo(s,MID); bgCtx.stroke();

  // Border canvas — glow biru tipis
  bgCtx.strokeStyle = 'rgba(147,197,253,0.4)';
  bgCtx.lineWidth   = 2;
  bgCtx.strokeRect(1,1,s-2,s-2);
}

/* Guide layer — ghost letter/shape di atas grid */
function drawGuide(){
  if(!gCtx) return;
  const s=cDraw.width;
  gCtx.clearRect(0,0,s,s);
  if(!hintOn) return;

  const it  = DATA[mode][itemIdx];
  const cx  = s/2, cy=s/2, R=s*0.33;

  gCtx.save();

  if(mode==='huruf'||mode==='angka'){
    // Ghost huruf: fill transparan ungu/biru muda, persis seperti di foto
    const fs=Math.round(s*0.72);
    gCtx.font=`900 ${fs}px 'Fredoka One',sans-serif`;
    gCtx.textAlign='center';
    gCtx.textBaseline='middle';

    // Fill transparan — warna ungu kebiruan sangat muda seperti foto
    gCtx.fillStyle='rgba(196,202,255,0.22)';
    gCtx.fillText(it.display, cx, cy+s*0.04);

    // Outline tebal tipis — ungu muda
    gCtx.strokeStyle='rgba(165,173,255,0.35)';
    gCtx.lineWidth=s*0.012;
    gCtx.lineJoin='round';
    gCtx.strokeText(it.display, cx, cy+s*0.04);

  } else if(mode==='kata'){
    const fs=Math.round(s*0.20);
    gCtx.font=`900 ${fs}px 'Fredoka One',sans-serif`;
    gCtx.textAlign='center'; gCtx.textBaseline='middle';
    gCtx.fillStyle='rgba(196,202,255,0.22)';
    gCtx.fillText(it.display,cx,cy);
    gCtx.strokeStyle='rgba(165,173,255,0.35)';
    gCtx.lineWidth=s*0.01; gCtx.strokeText(it.display,cx,cy);

  } else if(mode==='bentuk'){
    gCtx.fillStyle='rgba(196,202,255,0.22)';
    gCtx.strokeStyle='rgba(165,173,255,0.4)';
    gCtx.lineWidth=s*0.015;
    _shadowShape(gCtx,it.id,cx,cy,R);
    gCtx.fill(); gCtx.stroke();

  } else if(mode==='gambar'){
    gCtx.fillStyle='rgba(196,202,255,0.22)';
    gCtx.strokeStyle='rgba(165,173,255,0.4)';
    gCtx.lineWidth=s*0.015;
    _shadowGambar(gCtx,it.id,cx,cy,R,s);
  }

  gCtx.restore();

  // Label kecil di pojok kiri atas
  gCtx.save();
  gCtx.font=`700 ${Math.round(s*0.034)}px 'Nunito',sans-serif`;
  const lbl='✏️ Tiru bayangan ini!';
  const tw=gCtx.measureText(lbl).width;
  gCtx.fillStyle='rgba(255,255,255,0.9)';
  if(gCtx.roundRect) gCtx.roundRect(s*0.022,s*0.016,tw+s*0.044,s*0.052,s*0.01);
  else { gCtx.beginPath(); gCtx.rect(s*0.022,s*0.016,tw+s*0.044,s*0.052); }
  gCtx.fill();
  gCtx.fillStyle='#4F46E5';
  gCtx.textAlign='left'; gCtx.textBaseline='middle';
  gCtx.fillText(lbl, s*0.044, s*0.042);
  gCtx.restore();
}

function _shadowShape(t,id,cx,cy,R){
  t.beginPath();
  if(id==='lingkaran'){ t.arc(cx,cy,R,0,Math.PI*2); }
  else if(id==='segitiga'){ t.moveTo(cx,cy-R);t.lineTo(cx+R,cy+R);t.lineTo(cx-R,cy+R);t.closePath(); }
  else if(id==='persegi'){ t.rect(cx-R,cy-R,R*2,R*2); }
  else if(id==='bintang'){
    for(let i=0;i<5;i++){const a=i*4*Math.PI/5-Math.PI/2,b=a+2*Math.PI/5;
      const x1=cx+R*Math.cos(a),y1=cy+R*Math.sin(a),x2=cx+R*.38*Math.cos(b),y2=cy+R*.38*Math.sin(b);
      i===0?t.moveTo(x1,y1):t.lineTo(x1,y1);t.lineTo(x2,y2);}t.closePath();
  } else if(id==='hati'){
    t.moveTo(cx,cy+R*.55);
    t.bezierCurveTo(cx-R*1.1,cy-R*.4,cx-R*1.35,cy-R*1.3,cx,cy-R*.45);
    t.bezierCurveTo(cx+R*1.35,cy-R*1.3,cx+R*1.1,cy-R*.4,cx,cy+R*.55);
  } else if(id==='diamond'){ t.moveTo(cx,cy-R);t.lineTo(cx+R*.65,cy);t.lineTo(cx,cy+R);t.lineTo(cx-R*.65,cy);t.closePath(); }
}
function _shadowGambar(t,id,cx,cy,R,s){
  if(id==='matahari'){
    t.beginPath();t.arc(cx,cy,R*.46,0,Math.PI*2);t.fill();t.stroke();
    for(let i=0;i<8;i++){const a=i*Math.PI/4;t.beginPath();t.moveTo(cx+R*.58*Math.cos(a),cy+R*.58*Math.sin(a));t.lineTo(cx+R*.96*Math.cos(a),cy+R*.96*Math.sin(a));t.stroke();}
  } else if(id==='rumah'){
    t.fillRect(cx-R*.66,cy,R*1.32,R*.92);t.strokeRect(cx-R*.66,cy,R*1.32,R*.92);
    t.beginPath();t.moveTo(cx-R*.82,cy);t.lineTo(cx,cy-R*.88);t.lineTo(cx+R*.82,cy);t.closePath();t.fill();t.stroke();
  } else if(id==='pohon'){
    t.fillRect(cx-R*.12,cy+R*.22,R*.24,R*.72);t.strokeRect(cx-R*.12,cy+R*.22,R*.24,R*.72);
    t.beginPath();t.arc(cx,cy-R*.08,R*.58,0,Math.PI*2);t.fill();t.stroke();
  } else if(id==='ikan'){
    t.beginPath();t.ellipse(cx-R*.1,cy,R*.58,R*.32,0,0,Math.PI*2);t.fill();t.stroke();
    t.beginPath();t.moveTo(cx+R*.48,cy-R*.36);t.lineTo(cx+R*.98,cy);t.lineTo(cx+R*.48,cy+R*.36);t.closePath();t.fill();t.stroke();
  } else if(id==='kupu'){
    [[cx-R*.52,cy-R*.2,R*.44,R*.28,-.5],[cx+R*.52,cy-R*.2,R*.44,R*.28,.5],[cx-R*.42,cy+R*.25,R*.3,R*.18,.4],[cx+R*.42,cy+R*.25,R*.3,R*.18,-.4]].forEach(([ex,ey,rx,ry,rot])=>{t.beginPath();t.ellipse(ex,ey,rx,ry,rot,0,Math.PI*2);t.fill();t.stroke();});
    t.beginPath();t.moveTo(cx,cy-R*.42);t.lineTo(cx,cy+R*.42);t.lineWidth=s*0.018;t.stroke();
  } else if(id==='bunga'){
    for(let i=0;i<6;i++){const a=i*Math.PI/3;t.beginPath();t.ellipse(cx+R*.45*Math.cos(a),cy+R*.45*Math.sin(a),R*.24,R*.15,a,0,Math.PI*2);t.fill();t.stroke();}
    t.beginPath();t.arc(cx,cy,R*.21,0,Math.PI*2);t.fill();t.stroke();
  }
}

/* ════════ DRAW EVENTS ════════ */
function getPos(e){
  const r=cDraw.getBoundingClientRect();
  const sx=cDraw.width/r.width, sy=cDraw.height/r.height;
  const src=e.touches?e.touches[0]:e;
  return{x:(src.clientX-r.left)*sx, y:(src.clientY-r.top)*sy};
}
cDraw.addEventListener('mousedown',e=>{e.preventDefault();isDrawing=true;const p=getPos(e);lastX=p.x;lastY=p.y;dCtx.beginPath();dCtx.moveTo(lastX,lastY);});
cDraw.addEventListener('mousemove',e=>{e.preventDefault();if(!isDrawing)return;const p=getPos(e);dCtx.lineWidth=tool==='eraser'?size*3:size;dCtx.lineCap='round';dCtx.lineJoin='round';dCtx.strokeStyle=tool==='eraser'?'rgba(0,0,0,1)':color;dCtx.globalCompositeOperation=tool==='eraser'?'destination-out':'source-over';dCtx.lineTo(p.x,p.y);dCtx.stroke();lastX=p.x;lastY=p.y;});
cDraw.addEventListener('mouseup',  e=>{e.preventDefault();isDrawing=false;dCtx.beginPath();dCtx.globalCompositeOperation='source-over';});
cDraw.addEventListener('mouseleave',e=>{e.preventDefault();isDrawing=false;dCtx.beginPath();dCtx.globalCompositeOperation='source-over';});
cDraw.addEventListener('touchstart',e=>{e.preventDefault();isDrawing=true;const p=getPos(e);lastX=p.x;lastY=p.y;dCtx.beginPath();dCtx.moveTo(lastX,lastY);},{passive:false});
cDraw.addEventListener('touchmove', e=>{e.preventDefault();if(!isDrawing)return;const p=getPos(e);dCtx.lineWidth=tool==='eraser'?size*3:size;dCtx.lineCap='round';dCtx.lineJoin='round';dCtx.strokeStyle=tool==='eraser'?'rgba(0,0,0,1)':color;dCtx.globalCompositeOperation=tool==='eraser'?'destination-out':'source-over';dCtx.lineTo(p.x,p.y);dCtx.stroke();lastX=p.x;lastY=p.y;},{passive:false});
cDraw.addEventListener('touchend',  e=>{e.preventDefault();isDrawing=false;dCtx.beginPath();dCtx.globalCompositeOperation='source-over';},{passive:false});

/* ════════ TOOLS ════════ */
function setTool(t){ tool=t; document.getElementById('penBtn').classList.toggle('on',t==='pen'); document.getElementById('erBtn').classList.toggle('on',t==='eraser'); }
function clearDraw(){ if(dCtx){ dCtx.clearRect(0,0,cDraw.width,cDraw.height); } }
function toggleHint(){
  hintOn=!hintOn;
  drawGuide();
  const it=DATA[mode][itemIdx];
  document.getElementById('hintBtn').textContent=hintOn?'👁️ Sembunyikan Bayangan':'👁️ Tampilkan Bayangan';
  if(hintOn) speak(`Ini bayangannya. Tiru bentuk ${it.name} di atas bayangan itu ya!`);
  else speak('Bayangan disembunyikan. Coba gambar sendiri ya!');
}

/* ════════ PALETTE ════════ */
function buildPalette(){
  const p=document.getElementById('cPal'); p.innerHTML='';
  COLORS.forEach((c,i)=>{
    const d=document.createElement('div');
    d.className='c-dot'+(i===0?' on':'');
    d.style.background=c;
    if(c==='#ffffff') d.style.border='3px solid #CBD5E1';
    d.onclick=()=>{color=c;tool='pen';setTool('pen');document.querySelectorAll('.c-dot').forEach(x=>x.classList.remove('on'));d.classList.add('on');};
    p.appendChild(d);
  });
}
document.getElementById('szSl').addEventListener('input',function(){size=+this.value;});

/* ════════════════════════════════════════
   CHECK DRAWING — SISTEM KETAT
   Langsung SALAH jika gambar tidak sesuai target
   Coverage  = % area target yang ditutup anak
   Precision = % coretan anak yang masuk zona target
   Noise     = % coretan di luar semua zona

   ⭐⭐⭐ = coverage≥40% DAN precision≥55% DAN noise≤25%
   ⭐⭐   = coverage≥25% DAN precision≥40% DAN noise≤40%
   ⭐     = coverage≥12% DAN precision≥25%
   ☆☆☆  = LANGSUNG SALAH — semua kondisi lain
════════════════════════════════════════ */
function mkCanvas(s){ const c=document.createElement('canvas');c.width=c.height=s;return c; }

function renderShape(ctx, s, penalWidth){
  ctx.fillStyle='#000'; ctx.fillRect(0,0,s,s);
  const cx=s/2, cy=s/2, R=s*0.34;
  ctx.fillStyle='#fff'; ctx.strokeStyle='#fff';
  ctx.lineWidth=penalWidth; ctx.lineCap='round'; ctx.lineJoin='round';
  const it=DATA[mode][itemIdx];
  if(mode==='huruf'||mode==='angka'){
    ctx.font=`900 ${Math.round(s*0.72)}px 'Fredoka One',sans-serif`;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(it.display,cx,cy+s*0.04);
    ctx.lineWidth=penalWidth*1.2; ctx.strokeText(it.display,cx,cy+s*0.04);
  } else if(mode==='kata'){
    ctx.font=`900 ${Math.round(s*0.19)}px 'Fredoka One',sans-serif`;
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(it.display,cx,cy); ctx.lineWidth=penalWidth; ctx.strokeText(it.display,cx,cy);
  } else if(mode==='bentuk'){
    _drawShapeTmpl(ctx,it.id,cx,cy,R); ctx.fill(); ctx.stroke();
  } else if(mode==='gambar'){
    _drawGambarTmpl(ctx,it.id,cx,cy,R,s,penalWidth);
  }
}

function _drawShapeTmpl(ctx,id,cx,cy,R){
  ctx.beginPath();
  if(id==='lingkaran'){ ctx.arc(cx,cy,R,0,Math.PI*2); }
  else if(id==='segitiga'){ ctx.moveTo(cx,cy-R);ctx.lineTo(cx+R,cy+R);ctx.lineTo(cx-R,cy+R);ctx.closePath(); }
  else if(id==='persegi'){ ctx.rect(cx-R,cy-R,R*2,R*2); }
  else if(id==='bintang'){
    for(let i=0;i<5;i++){const a=i*4*Math.PI/5-Math.PI/2,b=a+2*Math.PI/5;const x1=cx+R*Math.cos(a),y1=cy+R*Math.sin(a),x2=cx+R*.38*Math.cos(b),y2=cy+R*.38*Math.sin(b);i===0?ctx.moveTo(x1,y1):ctx.lineTo(x1,y1);ctx.lineTo(x2,y2);}ctx.closePath();
  } else if(id==='hati'){
    ctx.moveTo(cx,cy+R*.55);ctx.bezierCurveTo(cx-R*1.1,cy-R*.4,cx-R*1.35,cy-R*1.3,cx,cy-R*.45);ctx.bezierCurveTo(cx+R*1.35,cy-R*1.3,cx+R*1.1,cy-R*.4,cx,cy+R*.55);
  } else if(id==='diamond'){ ctx.moveTo(cx,cy-R);ctx.lineTo(cx+R*.65,cy);ctx.lineTo(cx,cy+R);ctx.lineTo(cx-R*.65,cy);ctx.closePath(); }
}
function _drawGambarTmpl(ctx,id,cx,cy,R,s,lw){
  ctx.lineWidth=lw;
  if(id==='matahari'){ctx.beginPath();ctx.arc(cx,cy,R*.45,0,Math.PI*2);ctx.fill();for(let i=0;i<8;i++){const a=i*Math.PI/4;ctx.beginPath();ctx.moveTo(cx+R*.55*Math.cos(a),cy+R*.55*Math.sin(a));ctx.lineTo(cx+R*.95*Math.cos(a),cy+R*.95*Math.sin(a));ctx.stroke();}}
  else if(id==='rumah'){ctx.fillRect(cx-R*.65,cy,R*1.3,R*.9);ctx.beginPath();ctx.moveTo(cx-R*.8,cy);ctx.lineTo(cx,cy-R*.85);ctx.lineTo(cx+R*.8,cy);ctx.closePath();ctx.fill();}
  else if(id==='pohon'){ctx.fillRect(cx-R*.11,cy+R*.2,R*.22,R*.75);ctx.beginPath();ctx.arc(cx,cy-R*.1,R*.58,0,Math.PI*2);ctx.fill();}
  else if(id==='ikan'){ctx.beginPath();ctx.ellipse(cx-R*.1,cy,R*.58,R*.32,0,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.moveTo(cx+R*.48,cy-R*.35);ctx.lineTo(cx+R*.98,cy);ctx.lineTo(cx+R*.48,cy+R*.35);ctx.closePath();ctx.fill();}
  else if(id==='kupu'){ctx.beginPath();ctx.ellipse(cx-R*.52,cy-R*.2,R*.44,R*.28,-.5,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(cx+R*.52,cy-R*.2,R*.44,R*.28,.5,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(cx-R*.42,cy+R*.25,R*.3,R*.18,.4,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(cx+R*.42,cy+R*.25,R*.3,R*.18,-.4,0,Math.PI*2);ctx.fill();}
  else if(id==='bunga'){for(let i=0;i<6;i++){const a=i*Math.PI/3;ctx.beginPath();ctx.ellipse(cx+R*.44*Math.cos(a),cy+R*.44*Math.sin(a),R*.24,R*.15,a,0,Math.PI*2);ctx.fill();}ctx.beginPath();ctx.arc(cx,cy,R*.2,0,Math.PI*2);ctx.fill();}
}

function dilate(srcCanvas, s, radius){
  const dst=mkCanvas(s); const dc=dst.getContext('2d');
  dc.fillStyle='#000'; dc.fillRect(0,0,s,s);
  dc.globalCompositeOperation='source-over'; dc.globalAlpha=1;
  const steps=Math.max(3,Math.round(radius/4));
  for(let dr=1;dr<=radius;dr+=steps){
    for(let angle=0;angle<Math.PI*2;angle+=Math.PI/8){
      dc.drawImage(srcCanvas,Math.round(dr*Math.cos(angle)),Math.round(dr*Math.sin(angle)));
    }
  }
  dc.drawImage(srcCanvas,0,0); return dst;
}
function getBitmask(canvas){
  const s=canvas.width;
  const data=canvas.getContext('2d').getImageData(0,0,s,s).data;
  const mask=new Uint8Array(s*s);
  for(let i=0;i<s*s;i++) mask[i]=data[i*4]>80?1:0;
  return mask;
}

/* ════════ HELPER: gabung layer jadi 1 gambar PNG base64 untuk AI ════════ */
function getMergedCanvasBase64(){
  const s = cDraw.width;
  const merged = document.createElement('canvas');
  merged.width = merged.height = s;
  const mCtx = merged.getContext('2d');
  // Background putih bersih + coretan anak saja (TANPA guide/bayangan)
  // supaya AI bisa menilai gambar anak tanpa terganggu bayangan panduan
  mCtx.fillStyle = '#FFFFFF';
  mCtx.fillRect(0, 0, s, s);
  mCtx.drawImage(cDraw, 0, 0);
  return merged.toDataURL('image/png').split(',')[1];
}

/* ════════ DETEKSI CEPAT: apakah kanvas kosong ════════ */
function isCanvasEmpty(){
  const s = cDraw.width;
  const data = dCtx.getImageData(0, 0, s, s).data;
  let px = 0;
  for(let i = 0; i < s*s; i++) if(data[i*4+3] > 20) px++;
  return px < 30;
}

/* ════════ TAMPILKAN LOADING SAAT AI MENILAI ════════ */
function showAILoading(){
  // Tampilkan overlay result dengan pesan loading
  document.getElementById('reE').textContent = '🤖';
  document.getElementById('reT').textContent = 'AI Menilai...';
  document.getElementById('reT').style.color = '#8B5CF6';
  document.getElementById('reS').textContent = '⏳⏳⏳';
  document.getElementById('reM').textContent = 'Tunggu sebentar, AI sedang menganalisis gambarmu!';
  document.getElementById('resOv').classList.add('show');
}

/* ════════ CHECK DRAW — BERBASIS AI ════════ */
async function checkDraw(){
  // ── Cek apakah kanvas kosong ──
  if(isCanvasEmpty()){
    showResult({e:'😅',t:'Belum Digambar!',s:'☆☆☆',
      m:'Kanvas masih kosong! Tekan 👁️ Bantuan untuk melihat bayangannya ya!',
      c:'#64748B',stars:0});
    speak('Yuk coba gambar dulu! Tekan Bantuan untuk melihat panduannya ya!');
    return;
  }

  // Tampilkan loading
  showAILoading();

  const it    = DATA[mode][itemIdx];
  const imgB64 = getMergedCanvasBase64();

  // ── Susun prompt untuk AI ──
  const targetName = it.name;
  const modeLabel  = {
    huruf : `huruf "${it.display}"`,
    angka : `angka "${it.display}"`,
    kata  : `kata "${it.display}"`,
    bentuk: `bentuk ${it.name}`,
    gambar: `gambar ${it.name}`,
  }[mode] || it.name;

  const prompt = `Kamu adalah guru TK yang menilai gambar anak umur 4-6 tahun.
Anak diminta menggambar: ${modeLabel}.

Nilai gambarnya dengan 3 kemungkinan saja:
- 3 bintang (good): Objek BENAR dan BAGUS, bisa dikenali dengan jelas sebagai ${modeLabel}
- 2 bintang (mid): Objek BENAR tapi kurang bagus, masih bisa dikenali sebagai ${modeLabel} walaupun tidak rapi
- 0 bintang (wrong): Objek SALAH, tidak mirip ${modeLabel} sama sekali, atau cuma coretan tidak jelas, atau kanvas hampir kosong

TIDAK ADA 1 bintang. Hanya 0, 2, atau 3.

Jawab HANYA JSON ini (tanpa teks lain):
{"stars":<0/2/3>,"type":<"wrong"/"mid"/"good">,"reason":"<kalimat penyemangat singkat untuk anak TK, max 12 kata>"}`;

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: imgB64 } },
            { type: 'text', text: prompt }
          ]
        }]
      })
    });

    if(!resp.ok) throw new Error('API error ' + resp.status);
    const data = await resp.json();
    const raw  = data.content?.find(b => b.type === 'text')?.text || '';

    // Parse JSON dari respons AI
    let parsed;
    try {
      const clean = raw.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(clean);
    } catch(e) {
      throw new Error('Gagal parse JSON: ' + raw);
    }

    const stars  = [0,2,3].includes(parseInt(parsed.stars)) ? parseInt(parsed.stars) : 0;
    const type   = ['wrong','mid','good'].includes(parsed.type) ? parsed.type : (stars===0?'wrong':stars===2?'mid':'good');
    const reason = parsed.reason || '';

    const cfg = {
      wrong:{ e:'❌', t:'Salah!',      s:'☆☆☆', c:'#EF4444' },
      mid:  { e:'👍', t:'Bagus!',      s:'⭐⭐☆', c:'#3B82F6' },
      good: { e:'🌟', t:'LUAR BIASA!', s:'⭐⭐⭐', c:'#10B981' },
    };
    const base = cfg[type];
    const msg  = reason || {
      wrong: 'Belum tepat, coba lagi ya! Tekan 👁️ Bantuan untuk melihat panduannya.',
      mid:   'Benar! Tapi masih bisa lebih bagus lagi, ayo coba sekali lagi!',
      good:  'Gambarmu bagus sekali! Kamu anak yang hebat!',
    }[type];

    document.getElementById('resOv').classList.remove('show');
    showResult({ ...base, m: msg, stars });

    const vm = {
      wrong:'Belum tepat nih, coba lagi ya! Tekan Bantuan dulu!',
      mid  :'Benar! Tapi bisa lebih bagus, ayo coba lagi!',
      good :'Luar biasa! Gambarmu keren sekali! Kamu anak hebat!',
    };
    speak(vm[type]);

  } catch(err) {
    console.warn('[AI checkDraw] Fallback ke pixel-check karena:', err);
    // ── Fallback ke pixel-matching jika AI gagal ──
    document.getElementById('resOv').classList.remove('show');
    checkDrawFallback();
  }
}

/* ════════ FALLBACK: cek gambar anak (dipakai kalau AI gagal) ════════ */
function checkDrawFallback(){
  const s = cDraw.width;
  const data = dCtx.getImageData(0,0,s,s).data;

  // Hitung pixel terisi dan distribusi ke 4 kuadran
  let totalPx=0, q=[0,0,0,0];
  const half=Math.floor(s/2);
  for(let y=0;y<s;y++){
    for(let x=0;x<s;x++){
      const a=data[(y*s+x)*4+3];
      if(a>20){
        totalPx++;
        const qi=(y<half?0:2)+(x<half?0:1);
        q[qi]++;
      }
    }
  }

  const ratio    = totalPx/(s*s);
  const spread   = q.filter(v=>v>50).length; // berapa kuadran ada coretannya

  let stars, type;
  if(totalPx < 100){
    stars=0; type='wrong';
  } else if(spread < 2 || ratio < 0.03){
    stars=0; type='wrong';
  } else if(spread < 3 || ratio < 0.08){
    stars=2; type='mid';
  } else {
    stars=3; type='good';
  }

  const cfg={
    wrong:{ e:'❌', t:'Salah!',      s:'☆☆☆', m:'Belum tepat, coba lagi ya! Tekan 👁️ Bantuan untuk melihat panduan.',  c:'#EF4444' },
    mid:  { e:'👍', t:'Bagus!',      s:'⭐⭐☆', m:'Benar! Tapi masih bisa lebih bagus lagi, ayo coba sekali lagi!',      c:'#3B82F6' },
    good: { e:'🌟', t:'LUAR BIASA!', s:'⭐⭐⭐', m:'Gambarmu bagus sekali! Kamu anak yang hebat!',                       c:'#10B981' },
  };
  showResult({...cfg[type], stars});
  const vm={
    wrong:'Belum tepat nih, coba lagi ya! Tekan Bantuan dulu!',
    mid  :'Benar! Tapi bisa lebih bagus, ayo coba lagi!',
    good :'Luar biasa! Gambarmu keren sekali! Kamu anak yang hebat!',
  };
  speak(vm[type]);
}

function showResult({e,t,s,m,c,stars}){
  document.getElementById('reE').textContent=e;
  document.getElementById('reT').textContent=t; document.getElementById('reT').style.color=c;
  document.getElementById('reS').textContent=s; document.getElementById('reM').textContent=m;
  document.getElementById('resOv').classList.add('show');
  if(stars>0){ totalStars+=stars; document.getElementById('ipSc').textContent=totalStars; updateSt(); onStarsEarned(stars); }
  if(stars===3) launchConf();
  recordResult(stars);
}
function updateSt(){ const f=Math.min(5,Math.floor(totalStars/3)); document.getElementById('ipSt').textContent='⭐'.repeat(f)+'☆'.repeat(5-f); }
function closeRes(){ document.getElementById('resOv').classList.remove('show'); stopConf(); }
function nextItem(){ closeRes(); itemIdx=(itemIdx+1)%DATA[mode].length; selectItem(itemIdx); }

/* ════════ CONFETTI ════════ */
const cConf2=document.getElementById('cConf'); const cfx=cConf2.getContext('2d'); let cfp=[];
function launchConf(){
  cConf2.width=innerWidth; cConf2.height=innerHeight; cfp=[];
  const cols=['#FFE66D','#FF6B35','#4ECDC4','#A78BFA','#F472B6','#34D399','#60A5FA'];
  for(let i=0;i<130;i++) cfp.push({x:Math.random()*cConf2.width,y:-20,vy:2+Math.random()*4,vx:(Math.random()-.5)*4,rot:Math.random()*360,vr:(Math.random()-.5)*8,col:cols[Math.floor(Math.random()*cols.length)],w:8+Math.random()*12,h:4+Math.random()*6});
  animConf();
}
function animConf(){
  cfx.clearRect(0,0,cConf2.width,cConf2.height);
  cfp.forEach(p=>{p.y+=p.vy;p.x+=p.vx;p.rot+=p.vr;if(p.y>cConf2.height)p.y=-20;cfx.save();cfx.translate(p.x,p.y);cfx.rotate(p.rot*Math.PI/180);cfx.fillStyle=p.col;cfx.fillRect(-p.w/2,-p.h/2,p.w,p.h);cfx.restore();});
  confAnimId=requestAnimationFrame(animConf);
}
function stopConf(){ if(confAnimId){cancelAnimationFrame(confAnimId);confAnimId=null;}cfx.clearRect(0,0,cConf2.width,cConf2.height); }

/* ════════ FLOAT FEEDBACK ════════ */
function floatFb(txt){ const el=document.createElement('div');el.className='ff';el.textContent=txt;document.body.appendChild(el);setTimeout(()=>el.remove(),900); }

/* ════════ MATCHING GAME ════════ */
function renderMatch(){
  matchSelL=null; matchSelR=null; matchedPairs=[];
  const prog=document.getElementById('matchProgress');
  if(prog) prog.textContent='0 / '+DATA.jodoh.length+' ✅';
  const g=document.getElementById('mGrid'); g.innerHTML='';
  const items=DATA.jodoh; const sR=[...items].sort(()=>Math.random()-.5);
  const lc=document.createElement('div'); lc.className='m-col'; lc.innerHTML='<div class="m-col-title">🔤 Huruf</div>';
  const rc=document.createElement('div'); rc.className='m-col'; rc.innerHTML='<div class="m-col-title">📝 Kata</div>';
  items.forEach(it=>{
    const el=document.createElement('div'); el.className='m-item'; el.dataset.h=it.huruf;
    el.innerHTML=`<div style="font-size:28px;font-weight:900;">${it.huruf}</div>`;
    el.onclick=()=>mSelL(el,it); lc.appendChild(el);
  });
  sR.forEach(it=>{
    const el=document.createElement('div'); el.className='m-item'; el.dataset.k=it.kata;
    el.innerHTML=`<div style="font-size:24px;">${it.emoji}</div><div style="font-size:12px;font-weight:800;color:#374151;margin-top:2px;">${it.kata}</div>`;
    el.onclick=()=>mSelR(el,it); rc.appendChild(el);
  });
  g.appendChild(lc); g.appendChild(rc);
  speak('Jodohkan huruf dengan kata yang benar! Klik huruf dulu lalu klik kata.');
}
function mSelL(el,it){
  if(el.classList.contains('matched')) return;
  document.querySelectorAll('.m-item[data-h]').forEach(m=>{if(!m.classList.contains('matched'))m.classList.remove('sel-l');});
  matchSelL={el,it}; el.classList.add('sel-l'); speak(`Huruf ${it.huruf}`); tryM();
}
function mSelR(el,it){
  if(el.classList.contains('matched')) return;
  document.querySelectorAll('.m-item[data-k]').forEach(m=>{if(!m.classList.contains('matched'))m.classList.remove('sel-r');});
  matchSelR={el,it}; el.classList.add('sel-r'); speak(it.kata); tryM();
}
function tryM(){
  if(!matchSelL||!matchSelR) return;
  const L=matchSelL, R=matchSelR; const ok=R.it.huruf===L.it.huruf;
  if(ok){
    L.el.classList.remove('sel-l'); L.el.classList.add('matched');
    R.el.classList.remove('sel-r'); R.el.classList.add('matched');
    matchedPairs.push(L.it.huruf); floatFb('✅🌟');
    const prog=document.getElementById('matchProgress');
    if(prog) prog.textContent=matchedPairs.length+' / '+DATA.jodoh.length+' ✅';
    speak(`Benar! Huruf ${L.it.huruf} untuk kata ${R.it.kata}. Hebat!`);
    totalStars+=2; document.getElementById('ipSc').textContent=totalStars; updateSt();
    onStarsEarned(2);
    recordResult(2, L.it.huruf+' - '+R.it.kata+' '+R.it.emoji);
    if(matchedPairs.length===DATA.jodoh.length){
      setTimeout(()=>{
        launchConf(); speak('Wah semua cocok! Kamu sangat hebat!');
        document.getElementById('reE').textContent='🏆';
        document.getElementById('reT').textContent='SEMPURNA!'; document.getElementById('reT').style.color='#D97706';
        document.getElementById('reS').textContent='⭐⭐⭐';
        document.getElementById('reM').textContent='Kamu berhasil menjodohkan semua! Luar biasa!';
        document.getElementById('resOv').classList.add('show');
        document.querySelector('.rb-next').textContent='🔄 Main Lagi';
        document.querySelector('.rb-next').onclick=()=>{closeRes();renderMatch();};
      },600);
    }
  } else {
    L.el.classList.add('wrong'); R.el.classList.add('wrong'); floatFb('❌');
    speak('Belum tepat, coba lagi ya sayang!');
    setTimeout(()=>{L.el.classList.remove('sel-l','wrong');R.el.classList.remove('sel-r','wrong');},600);
  }
  matchSelL=null; matchSelR=null;
}

function _getStreakForChild(child){
  if(!child) return 0;
  try{
    const key='reatif_streak_'+(child.name||'default').replace(/\s+/g,'_');
    const r=localStorage.getItem(key);
    if(!r) return 0;
    return JSON.parse(r).count||0;
  }catch(e){ return 0; }
}

/* ════════════════════════════════════════
   🔥 STREAK SYSTEM — TikTok Style
   - 10 bintang/hari = 1 streak
   - Pet berevolusi setiap milestone streak
   - Progress bar bintang harian di bottom
════════════════════════════════════════ */
const STREAK_STARS_NEEDED = 10; // bintang per hari untuk dapat streak

// Pet evolution stages — mirip TikTok streak pet
const STREAK_PETS = [
  { emoji:'🥚', name:'Telur Misterius',  minStreak:0  },
  { emoji:'🐣', name:'Bayi Menetas',     minStreak:1  },
  { emoji:'🐥', name:'Anak Ayam Imut',   minStreak:3  },
  { emoji:'🐤', name:'Si Kuning Lucu',   minStreak:5  },
  { emoji:'🐦', name:'Burung Kecil',     minStreak:7  },
  { emoji:'🦅', name:'Elang Muda',       minStreak:10 },
  { emoji:'🦋', name:'Kupu Cantik',      minStreak:14 },
  { emoji:'🐲', name:'Naga Bintang',     minStreak:21 },
  { emoji:'🦄', name:'Unicorn Ajaib',    minStreak:30 },
  { emoji:'🌟', name:'Bintang Abadi',    minStreak:50 },
];

function _getStreakKey(){
  const childName = localStorage.getItem('reatif_childname')||'default';
  return 'reatif_streak_'+childName.replace(/\s+/g,'_');
}

function _loadStreak(){
  try{
    const raw = localStorage.getItem(_getStreakKey());
    if(!raw) return _defaultStreak();
    return JSON.parse(raw);
  }catch(e){ return _defaultStreak(); }
}

function _defaultStreak(){
  return {
    count: 0,          // jumlah streak saat ini
    lastStreakDate: '', // tanggal terakhir streak dicatat (YYYY-MM-DD)
    todayStars: 0,     // bintang yang dikumpulkan hari ini
    todayDate: '',     // tanggal hari ini (YYYY-MM-DD)
    lastPetStage: 0,   // index pet terakhir
  };
}

function _saveStreak(data){
  localStorage.setItem(_getStreakKey(), JSON.stringify(data));
}

function _todayStr(){
  const d = new Date();
  return d.getFullYear()+'-'+(d.getMonth()+1).toString().padStart(2,'0')+'-'+d.getDate().toString().padStart(2,'0');
}

function _getPetForStreak(streakCount){
  let stage = STREAK_PETS[0];
  for(let i=STREAK_PETS.length-1;i>=0;i--){
    if(streakCount>=STREAK_PETS[i].minStreak){ stage=STREAK_PETS[i]; break; }
  }
  return stage;
}

// Dipanggil setiap kali anak dapat bintang
function onStarsEarned(starsEarned){
  if(starsEarned<=0) return;
  const data = _loadStreak();
  const today = _todayStr();

  // Reset todayStars jika hari baru
  if(data.todayDate !== today){
    data.todayStars = 0;
    data.todayDate = today;
  }

  const prevTodayStars = data.todayStars;
  data.todayStars += starsEarned;

  // Toast notifikasi setengah jalan (5 bintang)
  if(prevTodayStars < 5 && data.todayStars >= 5 && data.todayStars < STREAK_STARS_NEEDED){
    showToast('🔥 Sudah 5 bintang! Tinggal 5 lagi untuk streak!');
  }

  // Cek apakah baru mencapai 10 bintang hari ini
  const justReached = prevTodayStars < STREAK_STARS_NEEDED && data.todayStars >= STREAK_STARS_NEEDED;

  if(justReached){
    // Cek apakah streak masih berjalan (kemarin atau hari ini)
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
    const ydStr = yesterday.getFullYear()+'-'+(yesterday.getMonth()+1).toString().padStart(2,'0')+'-'+yesterday.getDate().toString().padStart(2,'0');

    if(data.lastStreakDate==='' || data.lastStreakDate===ydStr || data.lastStreakDate===today){
      // Lanjutkan atau mulai streak
      if(data.lastStreakDate !== today){
        data.count += 1;
        data.lastStreakDate = today;
      }
    } else {
      // Streak putus — reset ke 1
      data.count = 1;
      data.lastStreakDate = today;
    }

    const prevPet = _getPetForStreak(data.count-1);
    const newPet  = _getPetForStreak(data.count);
    const evolved = newPet.emoji !== prevPet.emoji;
    data.lastPetStage = STREAK_PETS.indexOf(newPet);

    _saveStreak(data);
    _refreshStreakUI(data);
    _showStreakCelebration(data, evolved, prevPet, newPet);
  } else {
    _saveStreak(data);
    _refreshStreakUI(data);
  }

  // Update daily bar animasi
  _animateDailyBar(data);
}

function _refreshStreakUI(data){
  const today = _todayStr();
  if(data.todayDate!==today){ data.todayStars=0; }

  const pet = _getPetForStreak(data.count);
  const stars = Math.min(data.todayStars, STREAK_STARS_NEEDED);
  const pct = Math.min(100, (stars/STREAK_STARS_NEEDED)*100);

  // Widget topbar
  const swCount = document.getElementById('swCount');
  const swPet   = document.getElementById('swPet');
  const swFire  = document.getElementById('swFire');
  const widget  = document.getElementById('streakWidget');
  if(swCount) swCount.textContent = data.count;
  if(swPet)   swPet.textContent   = pet.emoji;
  if(swFire){
    if(data.count===0) swFire.textContent='🔥';
    else if(data.count<5) swFire.textContent='🔥';
    else if(data.count<14) swFire.textContent='🔥';
    else swFire.textContent='🔥';
  }
  if(widget){
    // Streak beku jika hari ini belum dapat bintang dan sudah pernah streak
    const todayHasStars = data.todayDate===today && data.todayStars>0;
    widget.classList.toggle('frozen', data.count>0 && !todayHasStars);
  }

  // Bottom daily bar
  const fill = document.getElementById('sdbFill');
  const sdbCur = document.getElementById('sdbCur');
  const sdbStars = document.getElementById('sdbStars');
  if(fill) fill.style.width = pct+'%';
  if(sdbCur) sdbCur.textContent = Math.min(stars, STREAK_STARS_NEEDED);
  if(sdbStars){
    let html='';
    for(let i=0;i<STREAK_STARS_NEEDED;i++){
      html += `<span class="sdb-star${i<stars?' lit':''}">⭐</span>`;
    }
    sdbStars.innerHTML=html;
  }

  // Info panel kanan
  const ipsCount   = document.getElementById('ipsCount');
  const ipsPet     = document.getElementById('ipsPet');
  const ipsPetName = document.getElementById('ipsPetName');
  if(ipsCount)   ipsCount.textContent   = data.count;
  if(ipsPet)     ipsPet.textContent     = pet.emoji;
  if(ipsPetName) ipsPetName.textContent = pet.name;

  // ── Sidebar streak card ──
  const sbsCount = document.getElementById('sbsCount');
  const sbsPet   = document.getElementById('sbsPet');
  const sbsCur   = document.getElementById('sbsCur');
  const sbsBar   = document.getElementById('sbsBar');
  const sbsPct   = document.getElementById('sbsPct');
  const sbsStars = document.getElementById('sbsStars');
  if(sbsCount) sbsCount.textContent = data.count;
  if(sbsPet)   sbsPet.textContent   = pet.emoji;
  if(sbsCur)   sbsCur.textContent   = Math.min(stars, STREAK_STARS_NEEDED);
  if(sbsBar)   sbsBar.style.width   = pct+'%';
  if(sbsPct)   sbsPct.textContent   = Math.round(pct);
  if(sbsStars){
    let html='';
    for(let i=0;i<STREAK_STARS_NEEDED;i++){
      html+=`<span style="font-size:12px;opacity:${i<stars?1:.25};filter:${i<stars?'drop-shadow(0 0 3px rgba(255,180,0,.8))':'none'};transition:all .3s;">⭐</span>`;
    }
    sbsStars.innerHTML=html;
  }

  // Streak widget topbar
  const wCount = document.getElementById('swCount');
  if(wCount) wCount.textContent = data.count;
}

function _animateDailyBar(data){
  const today = _todayStr();
  if(data.todayDate!==today) data.todayStars=0;
  const stars = Math.min(data.todayStars, STREAK_STARS_NEEDED);
  const pct   = Math.min(100,(stars/STREAK_STARS_NEEDED)*100);
  const fill  = document.getElementById('sdbFill');
  if(fill){
    fill.style.transition='width .5s cubic-bezier(.34,1.56,.64,1)';
    fill.style.width = pct+'%';
  }
}

function _showStreakCelebration(data, evolved, prevPet, newPet){
  const modal  = document.getElementById('streakModal');
  const smNum  = document.getElementById('smNum');
  const smPet  = document.getElementById('smPet');
  const smPetName = document.getElementById('smPetName');
  const smEvolve  = document.getElementById('smEvolve');
  const smTitle   = document.getElementById('smTitle');
  const smMsg     = document.getElementById('smMsg');
  const smFire    = document.getElementById('smFire');
  const smDay     = document.getElementById('smDayText');

  if(!modal) return;

  if(smNum) smNum.textContent = data.count;
  if(smPet) smPet.textContent = newPet.emoji;
  if(smPetName) smPetName.textContent = newPet.name;

  const dayWord = data.count===1 ? 'Hari Pertama! 🌟' : `${data.count} Hari Berturut-turut! 🎉`;
  if(smDay) smDay.textContent = dayWord;

  if(evolved && smEvolve){
    smEvolve.style.display='block';
    smEvolve.textContent = `✨ Pet naik level! ${prevPet.emoji} → ${newPet.emoji} ${newPet.name}!`;
  } else if(smEvolve){
    smEvolve.style.display='none';
  }

  const msgs = [
    'Semangat terus belajar setiap hari ya! 💪',
    'Luar biasa! Kamu konsisten belajar! 🌈',
    'Terus pertahankan streak-mu! 🔥',
    'Kamu makin hebat setiap harinya! ⭐',
    'Wow! Dedikasi yang luar biasa! 🏆',
    'Petmu senang kamu rajin belajar! 🎉',
  ];
  const titles = [
    'STREAK BARU! 🎊',
    'LUAR BIASA! 🔥',
    'KONSISTEN! 💪',
    'MANTAP! ⭐',
    'STREAK API! 🔥🔥',
    'LEGENDA! 👑',
  ];
  const ti = Math.min(Math.floor(data.count/5), titles.length-1);
  const mi = Math.floor(Math.random()*msgs.length);

  if(smTitle) smTitle.textContent = titles[ti];
  if(smMsg)   smMsg.textContent   = msgs[mi];

  if(smFire){
    smFire.textContent = data.count>=30?'🏆':data.count>=14?'🔥':data.count>=7?'🔥':'🔥';
    smFire.style.fontSize = Math.min(90+data.count*2, 120)+'px';
  }

  modal.classList.add('show');
  speak(`Luar biasa! Streak ${data.count} hari! Petmu ${newPet.name}!`);
}

function closeStreakModal(){
  document.getElementById('streakModal').classList.remove('show');
}

function openStreakModal(){
  const data = _loadStreak();
  const today = _todayStr();
  if(data.todayDate!==today) data.todayStars=0;
  const pet = _getPetForStreak(data.count);

  const smNum  = document.getElementById('smNum');
  const smPet  = document.getElementById('smPet');
  const smPetName=document.getElementById('smPetName');
  const smEvolve=document.getElementById('smEvolve');
  const smTitle=document.getElementById('smTitle');
  const smMsg  =document.getElementById('smMsg');
  const smDay  =document.getElementById('smDayText');
  const smFire =document.getElementById('smFire');

  if(smNum) smNum.textContent=data.count;
  if(smPet) smPet.textContent=pet.emoji;
  if(smPetName) smPetName.textContent=pet.name;
  if(smEvolve) smEvolve.style.display='none';
  if(smDay){
    const stars=Math.min(data.todayStars,STREAK_STARS_NEEDED);
    smDay.textContent=data.count===0?'Mulai streak hari ini! 💪':`${data.count} Hari Berturut-turut! 🎉`;
  }
  if(smFire) smFire.textContent='🔥';

  const nextPet = STREAK_PETS.find(p=>p.minStreak>data.count);
  if(smTitle) smTitle.textContent = data.count===0?'BELUM ADA STREAK':'STREAK KAMU 🔥';
  if(smMsg){
    if(data.count===0){
      smMsg.textContent = `Kumpulkan ${STREAK_STARS_NEEDED} bintang hari ini untuk mulai streak!`;
    } else if(nextPet){
      smMsg.textContent = `Pet berikutnya ${nextPet.emoji} "${nextPet.name}" di streak ke-${nextPet.minStreak}! Semangat!`;
    } else {
      smMsg.textContent = 'Kamu sudah mencapai level tertinggi! Luar biasa! 🌟';
    }
  }

  document.getElementById('streakModal').classList.add('show');
}

// Inisialisasi streak saat dashboard dibuka
function initStreakForChild(){
  const bar = document.getElementById('streakDailyBar');
  if(bar) bar.style.display='flex';
  const data = _loadStreak();
  // Cek apakah streak putus (tidak belajar kemarin)
  if(data.count>0 && data.lastStreakDate){
    const today = _todayStr();
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate()-1);
    const ydStr = yesterday.getFullYear()+'-'+(yesterday.getMonth()+1).toString().padStart(2,'0')+'-'+yesterday.getDate().toString().padStart(2,'0');
    if(data.lastStreakDate!==today && data.lastStreakDate!==ydStr){
      // Streak putus!
      data.count=0; data.lastStreakDate='';
      _saveStreak(data);
      showToast('😢 Streak putus! Mulai lagi ya, kumpulkan 10 bintang hari ini!');
    }
  }
  _refreshStreakUI(data);
}

/* ════════ SOFT REFRESH ════════ */
// Intercept F5 / Ctrl+R — lakukan soft refresh (reload data, tetap di halaman)
window.addEventListener('keydown', e=>{
  const isRefresh = e.key==='F5' || (e.ctrlKey && e.key==='r') || (e.metaKey && e.key==='r');
  if(!isRefresh) return;
  e.preventDefault();
  softRefresh();
});

async function softRefresh(){
  showToast('🔄 Memperbarui data...');
  // Reload data parent dari Firebase
  const sess = DB.getSession();
  if(sess?.email){
    const fresh = await DB.getParent(sess.email);
    if(fresh) _currentParent = fresh;
  }
  // Refresh tampilan sesuai halaman yang sedang aktif
  const view = sessionStorage.getItem('reatif_view');
  if(view==='dashboard'){
    const m = sessionStorage.getItem('reatif_mode')||mode||'huruf';
    setupCanvas();
    if(m!=='jodoh'){ drawBgGrid(); drawGuide(); }
    if(m==='jodoh') renderMatch();
    initStreakForChild();
    showToast('✅ Data diperbarui!');
  } else if(view==='portal'){
    _ppRefreshAll();
    showToast('✅ Data diperbarui!');
  } else {
    showToast('✅ Data diperbarui!');
  }
}

/* ════════ INIT ════════ */
window.addEventListener('load',()=>{
  initAuth();
  setupCanvas(); buildPalette();
  window.addEventListener('resize',()=>{
    if(document.getElementById('dashboard').classList.contains('show')){
      setupCanvas(); if(mode!=='jodoh'){ drawBgGrid(); drawGuide(); }
    }
  });
});

/* ── Global expose ── */
window.backToLanding = backToLanding;
window.softRefresh = softRefresh;
window.checkDraw = checkDraw;
window.clPickAv = clPickAv;
window.clUpdateBtn = clUpdateBtn;
window.clearDraw = clearDraw;
window.clearHistory = clearHistory;
window.closeAuthGate = closeAuthGate;
window.closeParentPortal = closeParentPortal;
window.closePinModal = closePinModal;
window.closeRes = closeRes;
window.closeStreakModal = closeStreakModal;
window.cycleAddAvatar = cycleAddAvatar;
window.doAddChild = doAddChild;
window.doChildLogin = doChildLogin;
window.doLogin = doLogin;
window.doLogout = doLogout;
window.doRegister = doRegister;
window.exploreFirst = exploreFirst;
window.nextItem = nextItem;
window.openChildLogin = openChildLogin;
window.openStreakModal = openStreakModal;
window.pinOk = pinOk;
window.ppFilterHistory = ppFilterHistory;
window.ppOpenAddChild = ppOpenAddChild;
window.ppShowPage = ppShowPage;
window.renderMatch = renderMatch;
window.setTool = setTool;
window.showAuthGate = showAuthGate;
window.startMode = startMode;
window.switchAuthTab = switchAuthTab;
window.switchMode = switchMode;
window.toggleHint = toggleHint;
window.togglePinEye = togglePinEye;
window.toggleSb = toggleSb;
window.toggleSound = toggleSound;