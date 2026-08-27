/* ============================= ÉTAT LOCAL (miroir du serveur) ============================= */
let articles = [];
let sorties = [];
let sessionInfo = { nom: null };
let activeTab = 'stock';
let cart = []; // {articleId, quantite}
let stockSearch = '';
let lowOnly = false;
let ticketModal = null; // sortie détaillée affichée

/* ============================= UTILITAIRES ============================= */
function money(n){ return Math.round(n).toLocaleString('fr-FR') + ' FCFA'; }
function fmtDate(iso){
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'}) + ' à ' +
         d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
}
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escapeAttr(s){ return escapeHtml(s); }
function findArticle(id){ return articles.find(a=>a.id===id); }
function stockValeurTotale(){ return articles.reduce((s,a)=> s + a.prixUnitaire*a.quantite, 0); }
function articlesEnAlerte(){ return articles.filter(a=> a.quantite <= a.seuil); }

function toast(msg, isErr){
  const wrap = document.getElementById('toast-wrap');
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; el.style.transition='opacity .3s'; setTimeout(()=>el.remove(),300); }, 2800);
}

/* ============================= APPELS API ============================= */
async function api(method, url, body){
  const opts = { method, headers:{} };
  if(body !== undefined){ opts.headers['Content-Type']='application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(url, opts);
  if(r.status === 401){ window.location.href = '/login.html'; throw new Error('Session expirée.'); }
  let data = null;
  try{ data = await r.json(); }catch(e){ /* réponse vide */ }
  if(!r.ok){ throw new Error((data && data.error) || 'Erreur inconnue.'); }
  return data;
}

async function loadAll(){
  const [ses, arts, srt] = await Promise.all([
    api('GET','/api/session'),
    api('GET','/api/articles'),
    api('GET','/api/sorties')
  ]);
  sessionInfo = ses;
  articles = arts;
  sorties = srt;
}

/* ============================= RENDU PRINCIPAL ============================= */
function render(){
  const root = document.getElementById('app-root');
  root.innerHTML = `
    ${renderTopbar()}
    ${renderTabs()}
    <div id="tab-content">${activeTab==='stock' ? renderStockTab() : activeTab==='sorties' ? renderSortiesTab() : renderHistoriqueTab()}</div>
  `;
  attachHandlers();
  if(ticketModal) renderTicketModal(ticketModal); else closeModalIfAny();
}

function renderTopbar(){
  const nbAlert = articlesEnAlerte().length;
  return `
  <div class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <span class="eyebrow">Contrôle des flux d'articles</span>
        <h1>Registre de Stock</h1>
        <span class="sub">Montants en Francs CFA (FCFA)</span>
      </div>
      <div class="session-box">
        <div class="who"><b>${escapeHtml(sessionInfo.nom || 'Utilisateur')}</b>connecté(e)</div>
        <button class="btn btn-ghost btn-sm" id="logout-btn" style="background:rgba(255,255,255,.08);color:#fff;border-color:rgba(255,255,255,.25);">Déconnexion</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat-chip"><div class="num mono">${money(stockValeurTotale())}</div><div class="lbl">Valeur du stock</div></div>
      <div class="stat-chip"><div class="num mono">${articles.length}</div><div class="lbl">Articles référencés</div></div>
      <div class="stat-chip"><div class="num mono">${sorties.length}</div><div class="lbl">Sorties enregistrées</div></div>
      <div class="stat-chip ${nbAlert>0?'alert':''}"><div class="num mono">${nbAlert}</div><div class="lbl">Alertes stock bas</div></div>
    </div>
    <div class="ribbon"></div>
  </div>`;
}

function renderTabs(){
  const tabs = [
    {id:'stock', label:'Stock'},
    {id:'sorties', label:'Sorties', count: cart.length},
    {id:'historique', label:'Historique', count: sorties.length},
  ];
  return `<div class="tabs">
    ${tabs.map(t=>`
      <button class="tab-btn ${activeTab===t.id?'active':''}" data-tab="${t.id}">
        ${t.label}${t.count?`<span class="badge-count">${t.count}</span>`:''}
      </button>`).join('')}
  </div>`;
}

/* ============================= ONGLET STOCK ============================= */
function renderStockTab(){
  const filtered = articles
    .filter(a => a.nom.toLowerCase().includes(stockSearch.toLowerCase()))
    .filter(a => !lowOnly || a.quantite <= a.seuil)
    .sort((a,b)=> a.nom.localeCompare(b.nom,'fr'));

  return `
  <div class="card">
    <h2>Enregistrer un article</h2>
    <form id="add-article-form">
      <div class="form-row">
        <div>
          <label for="f-nom">Nom de l'article</label>
          <input type="text" id="f-nom" placeholder="Ex : Ramette papier A4" required maxlength="80">
        </div>
        <div>
          <label for="f-prix">Prix unitaire (FCFA)</label>
          <input type="number" id="f-prix" min="1" step="1" placeholder="0" required>
        </div>
        <div>
          <label for="f-qte">Quantité</label>
          <input type="number" id="f-qte" min="0" step="1" placeholder="0" required>
        </div>
        <div>
          <label for="f-seuil">Seuil d'alerte</label>
          <input type="number" id="f-seuil" min="0" step="1" value="5">
        </div>
      </div>
      <div style="display:flex;align-items:end;gap:14px;margin-top:12px;flex-wrap:wrap;">
        <div>
          <label>Prix global (calculé)</label>
          <div class="computed-box" id="computed-global">0 FCFA</div>
        </div>
        <button type="submit" class="btn btn-amber">+ Ajouter au registre</button>
      </div>
      <div class="error-msg" id="add-article-error"></div>
    </form>
  </div>

  <div class="card">
    <h2>Articles disponibles</h2>
    <div class="search-bar">
      <input type="search" id="stock-search" placeholder="Rechercher un article…" value="${escapeAttr(stockSearch)}">
      <label class="check-row"><input type="checkbox" id="low-only" ${lowOnly?'checked':''}> Stock bas uniquement</label>
    </div>
    ${filtered.length===0 ? emptyStock() : `
    <table>
      <thead><tr>
        <th>Article</th><th>Prix unitaire</th><th>Quantité</th><th>Prix global</th><th></th>
      </tr></thead>
      <tbody>
        ${filtered.map(a=>renderStockRow(a)).join('')}
      </tbody>
    </table>`}
  </div>`;
}

function emptyStock(){
  if(articles.length===0){
    return `<div class="empty-state">Aucun article enregistré pour l'instant.<br><b>Ajoutez votre premier article ci-dessus</b> pour démarrer le registre.</div>`;
  }
  return `<div class="empty-state">Aucun article ne correspond à ce filtre.</div>`;
}

function renderStockRow(a){
  const low = a.quantite <= a.seuil;
  if(a._editing){
    return `<tr>
      <td><input type="text" class="edit-nom" value="${escapeAttr(a.nom)}" style="width:100%"></td>
      <td><input type="number" class="edit-prix" value="${a.prixUnitaire}" min="1" step="1" style="width:100px"></td>
      <td><input type="number" class="edit-qte" value="${a.quantite}" min="0" step="1" style="width:80px"></td>
      <td class="num-cell">${money(a.prixUnitaire*a.quantite)}</td>
      <td class="row-actions">
        <button class="btn btn-sm btn-amber" data-save-edit="${a.id}">Enregistrer</button>
        <button class="btn btn-sm btn-ghost" data-cancel-edit="${a.id}">Annuler</button>
      </td>
    </tr>`;
  }
  return `<tr>
    <td class="article-name">${escapeHtml(a.nom)}<div class="field-hint">Seuil d'alerte : ${a.seuil}</div></td>
    <td class="num-cell">${money(a.prixUnitaire)}</td>
    <td><span class="qty-badge ${low?'low':''}">${a.quantite}</span></td>
    <td class="num-cell">${money(a.prixUnitaire*a.quantite)}</td>
    <td>
      <div class="row-actions">
        <input type="number" min="1" step="1" placeholder="Qté" class="restock-input" style="width:64px" id="restock-${a.id}">
        <button class="btn btn-sm btn-ghost" data-restock="${a.id}" title="Réapprovisionner">+ Stock</button>
        <button class="btn btn-sm btn-ghost" data-edit="${a.id}" title="Modifier">Modifier</button>
        <button class="btn btn-sm btn-ghost" data-delete="${a.id}" title="Supprimer">Suppr.</button>
      </div>
    </td>
  </tr>`;
}

/* ============================= ONGLET SORTIES ============================= */
function renderSortiesTab(){
  const avail = articles
    .filter(a=> a.nom.toLowerCase().includes(stockSearch.toLowerCase()))
    .sort((a,b)=> a.nom.localeCompare(b.nom,'fr'));
  const total = cart.reduce((s,l)=>{ const a=findArticle(l.articleId); return s + (a? a.prixUnitaire*l.quantite : 0); },0);

  return `
  <div class="grid-2">
    <div class="card">
      <h2>Choisir les articles à sortir</h2>
      <div class="search-bar"><input type="search" id="stock-search" placeholder="Rechercher un article…" value="${escapeAttr(stockSearch)}"></div>
      ${articles.length===0 ? `<div class="empty-state">Aucun article en stock. Ajoutez d'abord des articles dans l'onglet <b>Stock</b>.</div>` : `
      <div class="picker-list">
        ${avail.map(a=>`
          <div class="picker-item">
            <div>
              <div class="p-name">${escapeHtml(a.nom)}</div>
              <div class="p-meta">${money(a.prixUnitaire)} · disponible : ${a.quantite}</div>
            </div>
            <button class="btn btn-sm btn-amber" data-add-cart="${a.id}" ${a.quantite<=0?'disabled':''}>
              ${a.quantite<=0?'Épuisé':'Ajouter'}
            </button>
          </div>`).join('') || '<div class="empty-state">Aucun résultat.</div>'}
      </div>`}
    </div>

    <div class="card">
      <h2>Bon de sortie en cours</h2>
      ${cart.length===0 ? `<div class="empty-state">Le panier de sortie est vide.<br>Ajoutez des articles depuis la liste à gauche.</div>` : `
        <div>
          ${cart.map(l=>{
            const a = findArticle(l.articleId);
            if(!a) return '';
            return `<div class="cart-line">
              <div>
                <div class="article-name" style="font-size:13px">${escapeHtml(a.nom)}</div>
                <div class="field-hint">${money(a.prixUnitaire)} / unité</div>
              </div>
              <input type="number" min="1" max="${a.quantite}" step="1" value="${l.quantite}" class="cart-qty" data-cart-id="${a.id}">
              <div class="num-cell" style="text-align:right;font-weight:600;">${money(a.prixUnitaire*l.quantite)}</div>
              <button class="btn-icon btn-ghost btn-sm" data-remove-cart="${a.id}" title="Retirer">✕</button>
            </div>`;
          }).join('')}
        </div>
        <div class="cart-total"><span class="lbl">Total sortie</span><span class="val">${money(total)}</span></div>
        <div class="error-msg" id="sortie-error"></div>
        <button class="btn btn-rust" id="validate-sortie" style="width:100%;justify-content:center;margin-top:14px;">
          Valider la sortie &amp; générer le ticket
        </button>
      `}
    </div>
  </div>`;
}

/* ============================= ONGLET HISTORIQUE ============================= */
function renderHistoriqueTab(){
  const sorted = [...sorties].sort((a,b)=> new Date(b.date) - new Date(a.date));
  return `
  <div class="card">
    <h2>Historique des sorties</h2>
    ${sorted.length===0 ? `<div class="empty-state">Aucune sortie enregistrée pour le moment.</div>` : `
    <table>
      <thead><tr><th>N° Bon</th><th>Date</th><th>Opérateur</th><th>Articles</th><th>Total</th><th></th></tr></thead>
      <tbody>
        ${sorted.map(s=>`
          <tr>
            <td class="mono">${s.numero}</td>
            <td>${fmtDate(s.date)}</td>
            <td>${escapeHtml(s.auteur || '—')}</td>
            <td>${s.nbLignes} article${s.nbLignes>1?'s':''}</td>
            <td class="num-cell">${money(s.total)}</td>
            <td><button class="btn btn-sm btn-ghost" data-view-ticket="${s.id}">Voir le ticket</button></td>
          </tr>`).join('')}
      </tbody>
    </table>`}
  </div>`;
}

/* ============================= MODALE TICKET ============================= */
function renderTicketModal(sortie){
  let overlay = document.getElementById('ticket-modal-overlay');
  if(!overlay){
    overlay = document.createElement('div');
    overlay.id = 'ticket-modal-overlay';
    overlay.className = 'modal-overlay';
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = `
    <div class="modal-box">
      <div class="modal-head">
        <h3>Bon de sortie</h3>
        <button class="modal-close" id="close-ticket-modal">✕</button>
      </div>
      <div class="modal-body">
        <div class="ticket">
          <div class="ticket-top">
            <div class="tt-title">BON DE SORTIE</div>
            <div class="tt-num">${sortie.numero} — ${fmtDate(sortie.date)}</div>
            ${sortie.auteur ? `<div class="tt-auteur">Opérateur : ${escapeHtml(sortie.auteur)}</div>` : ''}
          </div>
          ${sortie.lignes.map(l=>`
            <div class="ticket-line">
              <span class="tl-name">${escapeHtml(l.nom)} ×${l.quantite}</span>
              <span>${money(l.prixGlobal)}</span>
            </div>
            <div class="ticket-line" style="opacity:.6;font-size:11px;">
              <span class="tl-name">&nbsp;&nbsp;PU ${money(l.prixUnitaire)}</span><span></span>
            </div>
          `).join('')}
          <div class="ticket-sep"></div>
          <div class="ticket-total"><span>TOTAL</span><span>${money(sortie.total)}</span></div>
          <div class="ticket-stamp-wrap"><span class="ticket-stamp">Sortie validée</span></div>
        </div>
        <div style="display:flex;gap:8px;margin-top:16px;">
          <a class="btn btn-rust" style="flex:1;justify-content:center;text-decoration:none;" href="/api/sorties/${sortie.id}/ticket.pdf" target="_blank" rel="noopener">Télécharger le PDF</a>
          <button class="btn btn-ghost" id="close-ticket-modal-2">Fermer</button>
        </div>
      </div>
    </div>`;
  document.getElementById('close-ticket-modal').onclick = ()=>{ ticketModal=null; render(); };
  document.getElementById('close-ticket-modal-2').onclick = ()=>{ ticketModal=null; render(); };
}
function closeModalIfAny(){
  const overlay = document.getElementById('ticket-modal-overlay');
  if(overlay) overlay.remove();
}

/* ============================= HANDLERS ============================= */
function attachHandlers(){
  document.querySelectorAll('.tab-btn').forEach(b=>{
    b.onclick = ()=>{ activeTab = b.dataset.tab; stockSearch=''; render(); };
  });

  const logoutBtn = document.getElementById('logout-btn');
  if(logoutBtn) logoutBtn.onclick = async ()=>{ await api('POST','/api/logout'); window.location.href='/login.html'; };

  // --- Onglet Stock : formulaire d'ajout ---
  const form = document.getElementById('add-article-form');
  if(form){
    const nomEl = document.getElementById('f-nom');
    const prixEl = document.getElementById('f-prix');
    const qteEl = document.getElementById('f-qte');
    const computedEl = document.getElementById('computed-global');
    const updateComputed = ()=>{
      const p = parseFloat(prixEl.value)||0, q = parseFloat(qteEl.value)||0;
      computedEl.textContent = money(p*q);
    };
    prixEl.oninput = updateComputed; qteEl.oninput = updateComputed;

    form.onsubmit = async (e)=>{
      e.preventDefault();
      const errEl = document.getElementById('add-article-error');
      errEl.textContent = '';
      const nom = nomEl.value.trim();
      const prixUnitaire = parseFloat(prixEl.value);
      const quantite = parseInt(qteEl.value,10);
      const seuil = parseInt(document.getElementById('f-seuil').value,10) || 0;
      try{
        await api('POST','/api/articles', {nom, prixUnitaire, quantite, seuil});
        toast(`« ${nom} » ajouté au registre.`);
        await loadAll();
        activeTab = 'stock';
        render();
      }catch(err){ errEl.textContent = err.message; }
    };
  }

  const searchEl = document.getElementById('stock-search');
  if(searchEl) searchEl.oninput = ()=>{ stockSearch = searchEl.value; renderPartial(); };
  const lowOnlyEl = document.getElementById('low-only');
  if(lowOnlyEl) lowOnlyEl.onchange = ()=>{ lowOnly = lowOnlyEl.checked; render(); };

  document.querySelectorAll('[data-restock]').forEach(btn=>{
    btn.onclick = async ()=>{
      const id = btn.dataset.restock;
      const input = document.getElementById('restock-'+id);
      const val = parseInt(input.value,10);
      if(!(val>0)){ toast('Indiquez une quantité valide à ajouter.', true); return; }
      try{
        const a = findArticle(id);
        await api('POST', `/api/articles/${id}/restock`, {quantite: val});
        toast(`Stock de « ${a.nom} » mis à jour (+${val}).`);
        await loadAll(); render();
      }catch(err){ toast(err.message, true); }
    };
  });
  document.querySelectorAll('[data-edit]').forEach(btn=>{
    btn.onclick = ()=>{ findArticle(btn.dataset.edit)._editing = true; render(); };
  });
  document.querySelectorAll('[data-cancel-edit]').forEach(btn=>{
    btn.onclick = ()=>{ delete findArticle(btn.dataset.cancelEdit)._editing; render(); };
  });
  document.querySelectorAll('[data-save-edit]').forEach(btn=>{
    btn.onclick = async ()=>{
      const a = findArticle(btn.dataset.saveEdit);
      const row = btn.closest('tr');
      const nom = row.querySelector('.edit-nom').value.trim();
      const prixUnitaire = parseFloat(row.querySelector('.edit-prix').value);
      const quantite = parseInt(row.querySelector('.edit-qte').value,10);
      try{
        await api('PUT', `/api/articles/${a.id}`, {nom, prixUnitaire, quantite, seuil:a.seuil});
        toast('Article mis à jour.');
        await loadAll(); render();
      }catch(err){ toast(err.message, true); }
    };
  });
  document.querySelectorAll('[data-delete]').forEach(btn=>{
    btn.onclick = async ()=>{
      const a = findArticle(btn.dataset.delete);
      if(confirm(`Supprimer « ${a.nom} » du registre ? Cette action est irréversible.`)){
        try{
          await api('DELETE', `/api/articles/${a.id}`);
          toast('Article supprimé.');
          await loadAll(); render();
        }catch(err){ toast(err.message, true); }
      }
    };
  });

  // --- Onglet Sorties ---
  document.querySelectorAll('[data-add-cart]').forEach(btn=>{
    btn.onclick = ()=>{
      const id = btn.dataset.addCart;
      const a = findArticle(id);
      const line = cart.find(l=>l.articleId===id);
      if(line){
        if(line.quantite < a.quantite) line.quantite++;
        else toast('Quantité disponible atteinte.', true);
      } else {
        cart.push({articleId:id, quantite:1});
      }
      render();
    };
  });
  document.querySelectorAll('.cart-qty').forEach(inp=>{
    inp.onchange = ()=>{
      const id = inp.dataset.cartId;
      const a = findArticle(id);
      let v = parseInt(inp.value,10);
      if(!(v>=1)) v = 1;
      if(v > a.quantite){ v = a.quantite; toast(`Stock disponible limité à ${a.quantite}.`, true); }
      cart.find(l=>l.articleId===id).quantite = v;
      render();
    };
  });
  document.querySelectorAll('[data-remove-cart]').forEach(btn=>{
    btn.onclick = ()=>{ cart = cart.filter(l=>l.articleId!==btn.dataset.removeCart); render(); };
  });
  const validateBtn = document.getElementById('validate-sortie');
  if(validateBtn){
    validateBtn.onclick = async ()=>{
      const errEl = document.getElementById('sortie-error');
      errEl.textContent = '';
      if(cart.length===0){ errEl.textContent='Le panier est vide.'; return; }
      try{
        const sortie = await api('POST','/api/sorties', { lignes: cart.map(l=>({articleId:l.articleId, quantite:l.quantite})) });
        cart = [];
        toast(`Sortie ${sortie.numero} enregistrée.`);
        await loadAll();
        ticketModal = sortie;
        render();
      }catch(err){ errEl.textContent = err.message; }
    };
  }

  // --- Onglet Historique ---
  document.querySelectorAll('[data-view-ticket]').forEach(btn=>{
    btn.onclick = async ()=>{
      try{
        ticketModal = await api('GET', `/api/sorties/${btn.dataset.viewTicket}`);
        render();
      }catch(err){ toast(err.message, true); }
    };
  });
}

function renderPartial(){
  const content = document.getElementById('tab-content');
  content.innerHTML = activeTab==='stock' ? renderStockTab() : renderSortiesTab();
  attachHandlers();
  const el = document.getElementById('stock-search');
  if(el){ el.focus(); el.selectionStart = el.selectionEnd = el.value.length; }
}

/* ============================= DÉMARRAGE ============================= */
(async function init(){
  try{
    await loadAll();
    if(!sessionInfo.authed){ window.location.href = '/login.html'; return; }
    document.getElementById('loading').style.display = 'none';
    const root = document.getElementById('app-root');
    root.style.opacity = '1';
    render();
  }catch(e){
    document.getElementById('loading').textContent = 'Erreur de chargement : ' + e.message;
  }
})();
